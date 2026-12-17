// Refund form (machine sign QR code -> https://innovend.net/refund?m=westleigh). Emulators only.
// Run after seed.cjs, with mock-resend writing /tmp/emails.jsonl.
process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
process.env.FIREBASE_STORAGE_EMULATOR_HOST = '127.0.0.1:9199';
const { chromium, devices } = (() => { try { return require('playwright'); } catch { return require('playwright-core'); } })();
const fs = require('fs');
const path = require('path');
const admin = require('../../functions/node_modules/firebase-admin');
admin.initializeApp({ projectId: 'demo-innovend', storageBucket: 'demo-innovend.appspot.com' });
const db = admin.firestore(); const bucket = admin.storage().bucket();

const BASE = 'http://127.0.0.1:5173';
const shots = process.env.SHOTS || path.join(require('os').tmpdir(), 'innovend-shots-refunds');
fs.mkdirSync(shots, { recursive: true });
const results = [];
const check = (name, ok, extra = '') => { results.push({ name, ok }); console.log(ok ? 'PASS' : 'FAIL', name, extra); };
const emails = () => (fs.existsSync('/tmp/emails.jsonl') ? fs.readFileSync('/tmp/emails.jsonl', 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : []);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const upload = (name, body, type = 'image/jpeg') => fetch(`http://127.0.0.1:9199/v0/b/demo-innovend.appspot.com/o?name=${encodeURIComponent(name)}`, { method: 'POST', headers: { 'Content-Type': type }, body }).then((r) => r.status);
const fsCreate = (fields) => fetch('http://127.0.0.1:8080/v1/projects/demo-innovend/databases/(default)/documents/refundRequests', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fields }) }).then((r) => r.status);
const S = (v) => ({ stringValue: v });

(async () => {
  const browser = await chromium.launch(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL, headless: true } : {});
  const errors = [];
  const ctx = await browser.newContext({ ...devices['iPhone 13'] });
  await ctx.addInitScript(() => localStorage.setItem('cookieConsent', 'accepted'));
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));

  // A real photo to upload: a screenshot of the page.
  await p.goto(BASE); await p.waitForSelector('[data-testid=hero]');
  const photo = await p.screenshot({ type: 'png' });
  const bigPhoto = await p.screenshot({ type: 'png', fullPage: true });

  // Footer link opens the form on the home page.
  await p.locator('footer button:has-text("Request a Refund")').click();
  await p.waitForSelector('[data-testid=refund-modal]');
  check('footer link opens the refund form', true);
  check('footer form has no location filled in', (await p.inputValue('[data-testid=refund-modal] input[placeholder="Business or place name"]')) === '');
  await p.keyboard.press('Escape');
  await p.waitForSelector('[data-testid=refund-modal]', { state: 'detached' });

  // QR code link opens it straight away with the location filled in.
  await p.goto(`${BASE}/refund?m=westleigh`);
  await p.waitForSelector('[data-testid=refund-modal]', { timeout: 15000 });
  check('QR link opens the refund form', true);
  check('QR link fills in the location', (await p.inputValue('[data-testid=refund-modal] input[placeholder="Business or place name"]')) === 'Westleigh pool');
  check('home page is behind the form', (await p.locator('[data-testid=hero]').count()) === 1);
  check('send is off until required fields are filled', await p.isDisabled('[data-testid=refund-submit]'));
  await p.click('button:has-text("Charged more than once")');
  await p.fill('input[placeholder="e.g. Coca-Cola"]', 'Coca-Cola');
  await p.fill('input[placeholder="2.25"]', '$2.25');
  await p.fill('input[placeholder="e.g. VM001"]', 'vm001');
  await p.fill('input[placeholder="1234"]', '4242');
  await p.fill('textarea[placeholder="What happened?"]', 'The reader charged me twice.');
  await p.setInputFiles('[data-testid=refund-photos]', [
    { name: 'a.png', mimeType: 'image/png', buffer: photo },
    { name: 'b.png', mimeType: 'image/png', buffer: bigPhoto },
  ]);
  await p.waitForSelector('img[alt="Photo 2"]');
  check('two photo previews show', (await p.locator('[data-testid=refund-modal] img').count()) === 2);
  await p.fill('input[autocomplete=name]', 'Pat Swimmer');
  await p.fill('[data-testid=refund-modal] input[type=email]', 'pat@example.com');
  await p.waitForSelector('[data-testid=refund-submit]:not([disabled])', { timeout: 30000 });
  await p.screenshot({ path: `${shots}/refund-form-phone.png`, fullPage: true });
  await p.click('[data-testid=refund-submit]');
  await p.waitForSelector('[data-testid=refund-code]', { timeout: 30000 });
  const code = (await p.textContent('[data-testid=refund-code]')).trim();
  check('reference number shown', /^[A-Z0-9]{6}$/i.test(code), code);
  check('no photo upload warning', (await p.locator('text=did not upload').count()) === 0);
  await p.screenshot({ path: `${shots}/refund-sent-phone.png` });
  await p.click('button:has-text("Done")');
  await p.waitForSelector('[data-testid=refund-modal]', { state: 'detached' });
  check('closing returns to the home page address', (await p.evaluate(() => location.pathname)) === '/');

  // Saved request, photos, emails.
  let snap;
  for (let i = 0; i < 40; i++) { snap = (await db.collection('refundRequests').where('email', '==', 'pat@example.com').get()).docs[0]; if (snap && snap.get('code')) break; await wait(500); }
  const r = snap.data(); const id = snap.id;
  check('request saved', !!snap && r.item === 'Coca-Cola' && r.amount === '2.25' && r.payment === 'card' && r.cardLast4 === '4242' && r.machineId === 'VM001' && r.location === 'Westleigh pool');
  check('CAPTCHA checked and token removed', r.captchaVerified === true && !('turnstileToken' in r) && r.status === 'new', JSON.stringify({ c: r.captchaVerified, s: r.status }));
  check('reference matches', r.code === code);
  const [files] = await bucket.getFiles({ prefix: `refunds/${id}/` });
  check('two photos stored', files.length === 2, files.map((f) => f.name).join(','));
  const sizes = await Promise.all(files.map(async (f) => (await f.getMetadata())[0]));
  check('photos are shrunk JPEGs under 2 MB', sizes.every((m) => m.contentType === 'image/jpeg' && Number(m.size) < 2 * 1024 * 1024), sizes.map((m) => m.size).join(','));
  await wait(3000);
  const metas = await Promise.all(files.map(async (f) => (await f.getMetadata())[0]));
  check('photos have no public download link', metas.every((m) => !(m.metadata && m.metadata.firebaseStorageDownloadTokens)));
  let mail = [];
  for (let i = 0; i < 20; i++) { mail = emails().filter((e) => e.subject && e.subject.includes(code)); if (mail.length >= 2) break; await wait(500); }
  check('customer gets a copy with the reference', mail.some((e) => [].concat(e.to).includes('pat@example.com') && /received/.test(e.subject)));
  check('admins get the refund alert', mail.some((e) => /Refund request .*\$2\.25 at Westleigh pool/.test(e.subject)));

  // Rules: what strangers cannot do.
  const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0]);
  check('cannot add more photos than the request said', (await upload(`refunds/${id}/3.jpg`, jpg)) === 403);
  check('cannot replace a photo', (await upload(`refunds/${id}/1.jpg`, jpg)) === 403);
  check('cannot upload to a request that does not exist', (await upload('refunds/nope123/1.jpg', jpg)) === 403);
  check('cannot upload other file types', (await upload(`refunds/${id}/3.jpg`, Buffer.from('%PDF-1.4'), 'application/pdf')) === 403);
  const old = await db.collection('refundRequests').add({ name: 'Old', email: 'old@example.com', location: 'x', item: 'x', amount: '1', payment: 'cash', problem: 'other', photoCount: 1, status: 'new', submittedAt: admin.firestore.Timestamp.fromMillis(Date.now() - 60 * 60 * 1000) });
  check('cannot add photos to an old request', (await upload(`refunds/${old.id}/1.jpg`, jpg)) === 403);
  check('strangers cannot read refund requests', (await fetch(`http://127.0.0.1:8080/v1/projects/demo-innovend/databases/(default)/documents/refundRequests/${id}`)).status === 403);
  check('strangers cannot open photos', (await fetch(`http://127.0.0.1:9199/v0/b/demo-innovend.appspot.com/o/${encodeURIComponent(`refunds/${id}/1.jpg`)}?alt=media`)).status === 403);
  const base = { name: S('X'), email: S('x@example.com'), location: S('x'), item: S('x'), payment: S('card'), problem: S('other'), photoCount: { integerValue: '0' }, status: S('new') };
  check('rejects a bad amount', (await fsCreate({ ...base, amount: S('free') })) === 403);
  check('rejects a full card number', (await fsCreate({ ...base, amount: S('1'), cardLast4: S('4242424242424242') })) === 403);
  check('rejects more than 3 photos', (await fsCreate({ ...base, amount: S('1'), photoCount: { integerValue: '9' } })) === 403);

  // Admin: Refunds tab.
  const ap = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  ap.on('pageerror', (e) => errors.push(e.message));
  await ap.addInitScript(() => localStorage.setItem('cookieConsent', 'accepted'));
  await ap.goto(`${BASE}/admin-access-secure-portal`);
  await ap.waitForSelector('[data-testid=admin-login-modal]');
  await ap.fill('[data-testid=admin-login-modal] input[type=email]', 'admin@innovend.test');
  await ap.fill('[data-testid=admin-login-modal] input[type=password]', 'AdminPass123');
  await ap.waitForSelector('[data-testid=admin-send-code]:not([disabled])', { timeout: 30000 });
  const before = emails().length;
  await ap.click('[data-testid=admin-send-code]');
  await ap.waitForSelector('[data-testid=admin-code]', { timeout: 30000 });
  for (let i = 0; i < 40 && emails().length === before; i++) await ap.waitForTimeout(250);
  const acode = emails().filter((e) => /admin code/i.test(e.subject)).pop().subject.match(/(\d{6})/)[1];
  await ap.fill('[data-testid=admin-code]', acode);
  await ap.click('[data-testid=admin-verify]');
  await ap.waitForSelector('[data-testid=admin-portal]', { timeout: 30000 });
  await ap.locator('button:has-text("Refunds")').first().click();
  await ap.waitForSelector(`text=${code}`, { timeout: 15000 });
  check('admin sees the request in Refunds', true);
  check('requests that failed the CAPTCHA stay out of the Open list', (await ap.locator('text=old@example.com').count()) === 0 && (await db.collection('refundRequests').doc(old.id).get()).get('status') === 'spam');
  await ap.locator(`button:has-text("${code}")`).first().click();
  await ap.waitForSelector('img[alt="Photo 2"]', { timeout: 15000 });
  check('admin sees both photos', (await ap.locator('img[alt^="Photo "]').count()) === 2);
  await ap.screenshot({ path: `${shots}/refund-admin.png` });
  await ap.selectOption('select:near(:text("Status"))', 'refunded');
  await ap.fill('textarea[placeholder^="e.g. Refunded"]', 'Refunded to card 4242');
  await ap.click('button:has-text("Save")');
  await ap.waitForSelector('text=Saved.');
  const after = (await db.collection('refundRequests').doc(id).get()).data();
  check('admin can mark it refunded with a note', after.status === 'refunded' && after.adminNote === 'Refunded to card 4242');

  check('no page errors', errors.length === 0, errors.join(' | '));
  await old.delete();
  await browser.close();
  const failed = results.filter((x) => !x.ok);
  console.log(`\n${results.length - failed.length}/${results.length} passed. Screenshots: ${shots}`);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
