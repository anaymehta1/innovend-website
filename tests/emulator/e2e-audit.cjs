// Site audit checks (Dec 13 2026): public page, nav highlight, request form, feedback,
// admin sign in with the emailed code, and the 2FA claim enforced by the database rules.
// Run against the emulators only (see README).
// Uses Playwright if installed; otherwise playwright-core with the installed Chrome (PW_CHANNEL=chrome).
const { chromium } = (() => { try { return require('playwright'); } catch { return require('playwright-core'); } })();
const fs = require('fs');
const path = require('path');
const BASE = 'http://127.0.0.1:5173';
const shots = process.env.SHOTS || path.join(require('os').tmpdir(), 'innovend-shots-audit');
fs.mkdirSync(shots, { recursive: true });
const results = [];
const check = (name, ok, extra = '') => { results.push({ name, ok }); console.log(ok ? 'PASS' : 'FAIL', name, extra); };
const emails = () => (fs.existsSync('/tmp/emails.jsonl') ? fs.readFileSync('/tmp/emails.jsonl', 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : []);
const adminCode = () => { const m = emails().filter((e) => /admin code/i.test(e.subject)).pop(); return m && m.subject.match(/(\d{6})/)[1]; };
const restSignIn = async (email, password) => (await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password, returnSecureToken: true }) })).json();
const fsGet = (p, token) => fetch(`http://127.0.0.1:8080/v1/projects/demo-innovend/databases/(default)/documents/${p}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} }).then((r) => r.status);
const fsCreate = (coll, token, fields) => fetch(`http://127.0.0.1:8080/v1/projects/demo-innovend/databases/(default)/documents/${coll}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ fields }) }).then((r) => r.status);

async function scrollToSection(page, id) {
  await page.evaluate((i) => document.getElementById(i).scrollIntoView({ block: 'start' }), id);
  await page.waitForTimeout(400);
  return page.evaluate(() => document.querySelector('nav [data-active="true"]')?.textContent?.trim() || '(none)');
}

async function adminLogin(page) {
  await page.goto(`${BASE}/admin-access-secure-portal`);
  await page.waitForSelector('[data-testid=admin-login-modal]');
  await page.fill('[data-testid=admin-login-modal] input[type=email]', 'admin@innovend.test');
  await page.fill('[data-testid=admin-login-modal] input[type=password]', 'AdminPass123');
  await page.waitForSelector('[data-testid=admin-send-code]:not([disabled])', { timeout: 30000 });
  const before = emails().length;
  await page.click('[data-testid=admin-send-code]');
  await page.waitForSelector('[data-testid=admin-code]', { timeout: 30000 });
  for (let i = 0; i < 40 && emails().length === before; i++) await page.waitForTimeout(250);
  return adminCode();
}

(async () => {
  const browser = await chromium.launch(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL, headless: true } : {});
  const errors = [];
  const watch = (p) => p.on('pageerror', (e) => errors.push(e.message));

  // ---------------- Public page, desktop
  const desk = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  await desk.addInitScript(() => localStorage.setItem('cookieConsent', 'accepted'));
  const p = await desk.newPage(); watch(p);
  await p.goto(BASE); await p.waitForSelector('[data-testid=hero]');
  const w1 = await p.textContent('[data-testid=rotating-word]');
  await p.waitForTimeout(2600);
  const w2 = await p.textContent('[data-testid=rotating-word]');
  check('headline word rotates', w1 !== w2, `${w1} -> ${w2}`);
  check('h1 reads the full headline for screen readers', /Free Vending Machines for Your Business/.test(await p.textContent('h1')));
  await p.screenshot({ path: `${shots}/01-hero-desktop.png` });
  const expect = { about: 'About', services: 'Services', machines: 'Machines', products: 'Products', faq: 'FAQ' };
  for (const [id, label] of Object.entries(expect)) {
    const got = await scrollToSection(p, id);
    check(`nav highlights ${label} when reading #${id}`, got === label, `got ${got}`);
    if (id === 'services' || id === 'machines') await p.screenshot({ path: `${shots}/02-nav-${id}.png` });
  }
  await p.evaluate(() => window.scrollTo(0, 0)); await p.waitForTimeout(400);
  check('nothing highlighted at the top of the page', (await p.$('nav [data-active="true"]')) === null);
  await p.click('nav a:has-text("Machines")'); await p.waitForTimeout(1200);
  check('clicking Machines scrolls there and highlights it', (await p.evaluate(() => document.querySelector('nav [data-active="true"]')?.textContent)) === 'Machines');
  check('hash updates to #machines', (await p.evaluate(() => location.hash)) === '#machines');
  await p.screenshot({ path: `${shots}/03-full-desktop.png`, fullPage: true });

  // FAQ accordion
  await p.click('#faq button:has-text("How does InnoVend make money?")');
  check('FAQ opens', await p.isVisible('text=We buy products wholesale'));

  // ---------------- Service request form
  await p.click('nav button:has-text("Request a Machine")');
  await p.waitForSelector('[data-testid=service-request-modal]');
  await p.fill('[data-testid=service-request-modal] input[type=email]', 'lead@gym.test');
  const cb = '[data-testid=service-request-modal] input[type=checkbox]';
  const row = await p.locator(cb).locator('xpath=..').boundingBox();
  await p.mouse.click(row.x + row.width - 4, row.y + row.height / 2);
  check('blank space on the checkbox row does not tick it', !(await p.isChecked(cb)));
  await p.click('[data-testid=service-request-modal] label:has-text("I have read and agree")');
  check('clicking the words ticks it', await p.isChecked(cb));
  await p.click('[data-testid=sr-next-1]');
  const m = '[data-testid=service-request-modal]';
  await p.fill(`${m} input[autocomplete=given-name]`, 'Lena');
  await p.fill(`${m} input[autocomplete=family-name]`, 'Park');
  await p.fill(`${m} input[autocomplete=organization]`, 'Park Fitness LLC');
  await p.fill(`${m} input[autocomplete=address-line1]`, '200 Gym Way');
  await p.fill(`${m} input[autocomplete=address-level2]`, 'Gaithersburg');
  await p.fill(`${m} input[autocomplete=postal-code]`, '20878');
  await p.fill(`${m} input[type=tel]`, '(301) 555-2222');
  check('pasted phone with dashes keeps all 10 digits', (await p.inputValue(`${m} input[type=tel]`)) === '3015552222');
  await p.check(`${m} input[type=radio][value=Email]`);
  await p.check(`${m} input[type=radio][value="Gym or Fitness Center"]`);
  await p.check(`${m} input[type=radio][value=No]`);
  await p.check(`${m} input[type=radio][value="100-250"]`);
  await p.click('[data-testid=sr-next-2]');
  if (!(await p.isVisible('[data-testid=sr-next-3]'))) { await p.screenshot({ path: `${shots}/fail-step2.png`, fullPage: true }); console.log(await p.evaluate(() => [...document.querySelectorAll('[data-testid=service-request-modal] input')].map((i) => `${i.type}:${i.value}:${i.checked}`).join(' | '))); }
  await p.click('[data-testid=sr-next-3]');
  await p.check(`${m} input[type=checkbox]`);
  await p.waitForSelector('[data-testid=sr-submit]:not([disabled])', { timeout: 30000 });
  await p.screenshot({ path: `${shots}/04-request-review.png` });
  const mailsBefore = emails().length;
  await p.click('[data-testid=sr-submit]');
  await p.waitForSelector('[data-testid=success-modal]', { timeout: 20000 });
  check('service request submits', true);
  for (let i = 0; i < 40 && !emails().slice(mailsBefore).some((e) => e.to.includes('lead@gym.test')); i++) await p.waitForTimeout(250);
  check('visitor gets a confirmation email (sent by the server)', emails().slice(mailsBefore).some((e) => e.to.includes('lead@gym.test')));
  await p.click('[data-testid=success-modal] button:has-text("Done")');

  // ---------------- Feedback
  await p.click('footer button:has-text("Report a Website Issue")');
  await p.fill('[data-testid=feedback-modal] textarea', 'The FAQ arrow looks off on my tablet.');
  await p.click('[data-testid=feedback-modal] button[type=submit]');
  await p.waitForSelector('text=Your report was sent', { timeout: 15000 });
  check('feedback submits', true);

  // ---------------- Rules: forms reject junk
  check('rules: request with extra field rejected', (await fsCreate('serviceRequests', null, { email: { stringValue: 'a@b.co' }, status: { stringValue: 'pending' }, isVip: { booleanValue: true } })) === 403);
  check('rules: feedback spoofing another userId rejected', (await fsCreate('feedback', null, { description: { stringValue: 'long enough text' }, userId: { stringValue: 'someone' } })) === 403);

  // ---------------- Admin: password alone is not enough
  const tok = await restSignIn('admin@innovend.test', 'AdminPass123');
  check('rules: admin password-only token cannot list users', (await fsGet('users', tok.idToken)) === 403);
  check('rules: admin password-only token cannot read service requests', (await fsGet('serviceRequests', tok.idToken)) === 403);

  const a = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  await a.addInitScript(() => localStorage.setItem('cookieConsent', 'accepted'));
  const ap = await a.newPage(); watch(ap);
  // A session without the code (old style) gets signed out and sees no portal.
  await ap.goto(BASE); await ap.waitForSelector('[data-testid=hero]');
  await ap.evaluate(() => window.__innovendTest.signIn('admin@innovend.test', 'AdminPass123'));
  await ap.waitForTimeout(2500);
  check('password-only admin session is signed out by the app', await ap.isVisible('nav button:has-text("Client Log In")'));

  const code = await adminLogin(ap);
  check('admin code email arrives', !!code);
  await ap.fill('[data-testid=admin-code]', '000000');
  await ap.click('[data-testid=admin-verify]');
  await ap.waitForSelector('[data-testid=admin-login-modal] [role=alert]', { timeout: 15000 });
  check('wrong code rejected', true, await ap.textContent('[data-testid=admin-login-modal] [role=alert]'));
  await ap.fill('[data-testid=admin-code]', code);
  await ap.click('[data-testid=admin-verify]');
  await ap.waitForSelector('[data-testid=admin-portal]', { timeout: 30000 });
  check('admin portal opens after the code', true);
  check('header names the Admin Portal (not Home)', (await ap.textContent('[data-testid=portal-indicator]')).includes('Admin Portal'));
  check('no section highlighted inside the portal', (await ap.$('nav [data-active="true"]')) === null);
  await ap.screenshot({ path: `${shots}/05-admin-portal.png` });
  // Feedback inbox shows both the seeded and the new report
  const inboxBtn = ap.locator('button:has-text("Inbox")').first();
  if (await inboxBtn.count()) {
    await inboxBtn.click();
    await ap.click('button:has-text("Website feedback")').catch(() => {});
    await ap.waitForTimeout(800);
    check('admin inbox lists website feedback', (await ap.locator('text=The FAQ arrow looks off').count()) > 0 && (await ap.locator('text=Menu broken').count()) > 0);
    await ap.screenshot({ path: `${shots}/06-admin-feedback.png` });
  }
  // Analytics: geo from edge headers, old history kept, date ranges, service-area marks
  const track = (city, region) => fetch('http://127.0.0.1:5001/demo-innovend/us-central1/trackAnalytics', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-appengine-city': city, 'x-appengine-region': region, 'x-appengine-country': 'US', 'x-forwarded-for': '203.0.113.9' }, body: JSON.stringify({ data: { page: '/', section: 'Home', sessionId: `session_geo_${city.replace(/\W/g, '')}`, referrer: 'Direct' } }) }).then((r) => r.json());
  await track('rockville', 'md'); await track('rockville', 'md'); await track('fairfax', 'va');
  const geoDocs = await (await fetch('http://127.0.0.1:8080/v1/projects/demo-innovend/databases/(default)/documents/analytics?pageSize=300', { headers: { Authorization: 'Bearer owner' } })).json();
  const geo = (geoDocs.documents || []).map((d) => d.fields).filter((f) => f.city);
  check('visit stores city and state from edge headers', geo.some((f) => f.city.stringValue === 'Rockville' && f.region.stringValue === 'MD'));
  check('visit never stores the IP address', !JSON.stringify(geoDocs).includes('203.0.113.9'));
  await ap.click('[data-testid=tab-analytics]');
  await ap.waitForSelector('[data-testid=analytics-tab]');
  await ap.click('[data-testid=range-all]'); await ap.waitForTimeout(1500);
  const allViews = Number((await ap.textContent('[data-testid=an-page-views]')).replace(/,/g, ''));
  check('all time includes visits older than a year', allViews >= 6, String(allViews));
  await ap.screenshot({ path: `${shots}/12-analytics-all.png`, fullPage: true });
  await ap.click('[data-testid=range-7]'); await ap.waitForTimeout(1500);
  const weekViews = Number((await ap.textContent('[data-testid=an-page-views]')).replace(/,/g, ''));
  check('7 days excludes the old visits', weekViews === allViews - 3, `${weekViews} of ${allViews}`);
  check('Rockville is marked as service area', await ap.isVisible('[data-testid=top-location]:has-text("Rockville, MD") :text("Service area")'));
  check('Fairfax is not marked as service area', !(await ap.isVisible('[data-testid=top-location]:has-text("Fairfax, VA") :text("Service area")')));
  await ap.click('[data-testid=range-custom]');
  const y = new Date().getFullYear() - 1;
  await ap.fill('[data-testid=range-from]', `${y}-01-01`); await ap.fill('[data-testid=range-to]', `${y}-12-31`); await ap.waitForTimeout(1500);
  check('custom range shows only that year', (await ap.textContent('[data-testid=an-page-views]')).trim() === '2', await ap.textContent('[data-testid=range-label]'));
  await ap.click('[data-testid=range-7]'); await ap.waitForTimeout(1200);
  await ap.screenshot({ path: `${shots}/13-analytics-week.png`, fullPage: true });
  // Machine IDs: preview the rename, then apply it; references move to the new ID
  await ap.click('[data-testid=tab-machines]');
  await ap.click('[data-testid=machine-id-preview]');
  await ap.waitForSelector('[data-testid=machine-id-plan]', { timeout: 20000 });
  const planText = await ap.textContent('[data-testid=machine-id-plan]');
  check('machine ID preview lists old and new ID', planText.includes('VM100001') && planText.includes('VM101'), planText.slice(0, 80));
  await ap.screenshot({ path: `${shots}/14-machine-ids-preview.png` });
  const before = await (await fetch('http://127.0.0.1:8080/v1/projects/demo-innovend/databases/(default)/documents/machines/VM100001', { headers: { Authorization: 'Bearer owner' } })).status;
  check('preview changes nothing', before === 200);
  await ap.click('[data-testid=machine-id-apply]');
  await ap.waitForSelector('text=Renamed 1 machine', { timeout: 20000 });
  const biz = await (await fetch('http://127.0.0.1:8080/v1/projects/demo-innovend/databases/(default)/documents/businesses?pageSize=5', { headers: { Authorization: 'Bearer owner' } })).json();
  const ids = JSON.stringify(biz.documents.map((d) => d.fields.machines));
  const moved = await (await fetch('http://127.0.0.1:8080/v1/projects/demo-innovend/databases/(default)/documents/machines/VM101', { headers: { Authorization: 'Bearer owner' } })).json();
  check('machine renamed and business now lists VM101', ids.includes('VM101') && !ids.includes('VM100001') && moved.fields.legacyMachineId.stringValue === 'VM100001', ids);
  await ap.click('[data-testid=tab-overview]');
  // Back to website, then return
  await ap.click('nav a[aria-label="InnoVend home"]');
  await ap.waitForSelector('[data-testid=hero]');
  check('InnoVend logo goes back to the home page from the portal', true);
  await ap.click('nav button:has-text("Admin Portal")');
  await ap.waitForSelector('[data-testid=admin-portal]');
  await ap.click('nav button:has-text("Back to Website")');
  await ap.waitForSelector('[data-testid=hero]');
  check('Back to Website shows the public page', true);

  // ---------------- Page not found
  const nf = await browser.newPage();
  await nf.goto(`${BASE}/some-old-link`);
  await nf.waitForSelector('[data-testid=not-found]', { timeout: 15000 });
  check('unknown address shows the page not found page', (await nf.title()).includes('Page not found'));
  check('page not found is hidden from search', (await nf.locator('meta[name=robots][content=noindex]').count()) === 1);
  await nf.click('[data-testid=not-found] button:has-text("Go to the home page")');
  await nf.waitForSelector('[data-testid=hero]');
  check('page not found button goes home', (await nf.evaluate(() => location.pathname)) === '/');
  await nf.goto(`${BASE}/some-old-link`); await nf.waitForSelector('[data-testid=not-found]');
  await nf.click('nav a[aria-label="InnoVend home"]'); await nf.waitForSelector('[data-testid=hero]');
  check('logo goes home from page not found', (await nf.evaluate(() => location.pathname)) === '/');
  await nf.close();

  // ---------------- Mobile
  const mob = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await mob.addInitScript(() => localStorage.setItem('cookieConsent', 'accepted'));
  const mp = await mob.newPage(); watch(mp);
  await mp.goto(BASE); await mp.waitForSelector('[data-testid=hero]');
  await mp.screenshot({ path: `${shots}/07-hero-mobile.png` });
  await mp.click('button[aria-controls=mobile-menu]');
  await mp.screenshot({ path: `${shots}/08-menu-mobile.png` });
  await mp.click('#mobile-menu a:has-text("Services")'); await mp.waitForTimeout(1200);
  check('mobile menu closes and goes to Services', !(await mp.isVisible('#mobile-menu')) && (await mp.evaluate(() => location.hash)) === '#services');
  const overflow = await mp.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  check('no sideways scrolling on a phone', !overflow);
  await mp.screenshot({ path: `${shots}/09-full-mobile.png`, fullPage: true });

  for (const width of [768, 1024, 1280]) {
    const t = await browser.newContext({ viewport: { width, height: 900 } });
    await t.addInitScript(() => localStorage.setItem('cookieConsent', 'accepted'));
    const tp = await t.newPage(); await tp.goto(BASE); await tp.waitForSelector('[data-testid=hero]');
    check(`no sideways scrolling at ${width}px`, !(await tp.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)));
    const box = await tp.evaluate(() => { const r = document.querySelector('[data-testid=rotating-word] span').getBoundingClientRect(); return r.width > 20 && r.height > 20; });
    check(`rotating word has size at ${width}px`, box);
    await t.close();
  }
  check('no page errors', errors.length === 0, errors.join(' | '));
  await browser.close();
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} passed. Screenshots: ${shots}`);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
