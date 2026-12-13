const { chromium } = require('playwright');
const fs = require('fs');
const BASE = 'http://127.0.0.1:5173';
const shots = require('path').join(require('os').tmpdir(), 'innovend-shots-v2');
fs.mkdirSync(shots, { recursive: true });
const log = (...a) => console.log('•', ...a);
const emails = () => fs.existsSync('/tmp/emails.jsonl') ? fs.readFileSync('/tmp/emails.jsonl', 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : [];
const lastCode = (to) => { const m = emails().filter((e) => /activation code/i.test(e.subject) && e.to.includes(to)).pop(); return m && m.subject.match(/(\d{6})/)[1]; };
const initAdmin = () => { localStorage.setItem('cookieConsent', 'accepted'); localStorage.setItem('lastSeenVersion', '1.3.0'); };
const init = () => {}; // first time visitor: no cookie choice, never saw What's New
(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.addInitScript(initAdmin);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  await page.goto(BASE); await page.waitForTimeout(2500);
  await page.evaluate(() => localStorage.setItem('viewMode', 'admin'));
  await page.evaluate(() => window.__innovendTest.signIn('admin@innovend.test', 'AdminPass123'));
  await page.waitForSelector('[data-testid=admin-portal]', { timeout: 30000 });

  // ---- ADMIN INVITE
  await page.click('[data-testid=onboard-button]');
  await page.click('[data-testid=who-admin]');
  await page.screenshot({ path: `${shots}/01-who.png` });
  await page.click('button:has-text("Next")');
  await page.fill('input[name=firstName]', 'Puneet');
  await page.fill('input[name=lastName]', 'Test');
  await page.fill('input[name=email]', 'puneet@dad.test');
  await page.fill('input[name=phone]', '3015552222');
  await page.click('button:has-text("Next")');
  await page.screenshot({ path: `${shots}/02-security.png`, fullPage: true });
  await page.click('button:has-text("Next")');
  await page.screenshot({ path: `${shots}/03-review.png`, fullPage: true });
  await page.click('[data-testid=create-invite]');
  await page.waitForSelector('[data-testid=invite-link]', { timeout: 20000 });
  const link = (await page.textContent('[data-testid=invite-link]')).trim();
  await page.screenshot({ path: `${shots}/04-result.png`, fullPage: true });
  log('admin invite link created; text button:', await page.locator('[data-testid=text-link]').count());
  await page.click('button:has-text("Done")');
  await page.waitForTimeout(1500);
  const heads = emails().find((e) => e.to.includes('puneet@dad.test'));
  log('heads up email:', heads.subject, '| contains link?', heads.html.includes('/welcome?invite='));
  log('security email to admins:', emails().some((e) => /new admin invite/i.test(e.subject)));

  const url = link.replace('https://innovend.net', BASE);
  const c = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await c.addInitScript(init);
  const p = await c.newPage();
  p.on('pageerror', (e) => errors.push('client pageerror: ' + e.message));

  // preview twice does not burn the link
  await p.goto(url); await p.waitForSelector('[data-testid=start-setup]', { timeout: 15000 });
  await p.reload(); await p.waitForSelector('[data-testid=start-setup]', { timeout: 15000 });
  log('preview twice ok (link not burned by just loading)');
  await p.screenshot({ path: `${shots}/05-intro.png` });
  await p.click('[data-testid=start-setup]');
  log('busy overlay shown:', await p.waitForSelector('[data-testid=busy-overlay]', { timeout: 3000 }).then(() => true).catch(() => false));
  await p.waitForSelector('[data-testid=code-popup]', { timeout: 15000 });
  await p.screenshot({ path: `${shots}/06-code-popup.png` });
  log('popup with stay warning:', await p.locator('[data-testid=stay-warning]').count());
  await p.waitForTimeout(800);
  const code1 = lastCode('puneet@dad.test');
  log('code emailed:', !!code1);

  // second tab opening the same link is refused
  const p2 = await c.newPage();
  await p2.goto(url); await p2.waitForSelector('text=could not open this invite', { timeout: 15000 });
  log('reopen refused:', (await p2.textContent('[data-testid=welcome-page] p.text-gray-400')).trim().slice(0, 70));
  await p2.close();

  // wrong code, new code, old code fails, new code works
  await p.fill('input[name=accessCode]', '000000'.replace(/./g, (d, i) => (code1[i] === '0' ? '1' : '0')));
  await p.click('button:has-text("Continue")');
  await p.waitForSelector('text=tries left'); log('wrong code rejected');
  await p.click('[data-testid=new-code]'); await p.waitForSelector('text=We emailed you a new code', { timeout: 15000 }); await p.waitForTimeout(800);
  const code2 = lastCode('puneet@dad.test');
  log('new code differs:', code2 !== code1);
  if (code2 !== code1) {
    await p.fill('input[name=accessCode]', code1); await p.click('button:has-text("Continue")');
    await p.waitForSelector('text=tries left'); log('old code rejected');
  }
  await p.fill('input[name=accessCode]', code2); await p.click('button:has-text("Continue")');
  await p.waitForSelector('text=Code confirmed', { timeout: 15000 });
  await p.fill('input[name=new-password]', 'DadPassword2026');
  await p.fill('input[name=confirm-password]', 'DadPassword2026');
  await p.check('input[name=terms]');
  await p.click('button:has-text("Create my admin account")');
  await p.waitForSelector('text=Please meet every password rule', { timeout: 5000 });
  log('password without special character rejected');
  // server enforces it too
  const srv = await p.evaluate(async () => { const r = await fetch('http://127.0.0.1:5001/demo-innovend/us-central1/resetPasswordWithCode', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ data: { email: 'x@y.test', resetCode: '123456', newPassword: 'NoSpecial2026' } }) }); return r.json(); });
  log('server rejects weak reset password:', srv.error && srv.error.message);
  await p.fill('input[name=new-password]', 'DadPassword2026!');
  await p.fill('input[name=confirm-password]', 'DadPassword2026!');
  await p.screenshot({ path: `${shots}/07-password.png`, fullPage: true });
  await p.click('button:has-text("Create my admin account")');
  await p.waitForSelector('[data-testid=open-admin]', { timeout: 20000 });
  await p.screenshot({ path: `${shots}/08-done.png` });
  log('admin setup done; not auto signed in:', await p.evaluate(() => !window.__innovendTest?.currentUser?.()));
  await p.waitForTimeout(1500);
  log('emails:'); emails().forEach((e) => log('   ', e.to.join(','), '|', e.subject));

  // ---- CLIENT INVITE (existing business, link emailed)
  await page.click('[data-testid=onboard-button]');
  await page.click('[data-testid=who-existing]');
  await page.click('button:has-text("Next")');
  await page.fill('input[name=firstName]', 'Sam');
  await page.fill('input[name=lastName]', 'Staff');
  await page.fill('input[name=email]', 'sam@rainbow.test');
  await page.click('button:has-text("Next")');
  await page.locator('select').last().selectOption({ label: 'Rainbow Laundry (Rockville)' });
  await page.click('button:has-text("Next")'); // machine (unchecked)
  await page.click('button:has-text("Next")'); // security
  await page.click('text=Email the link for me');
  await page.click('button:has-text("Next")');
  await page.click('[data-testid=create-invite]');
  await page.waitForSelector('[data-testid=invite-link]', { timeout: 20000 });
  await page.click('button:has-text("Done")');
  await page.waitForTimeout(1500);
  const inv = emails().filter((e) => e.to.includes('sam@rainbow.test')).pop();
  const clink = inv.html.match(/href="(https:\/\/innovend\.net\/welcome\?invite=[^"]+)"/)[1].replace(/&amp;/g, '&');
  const cp = await c.newPage();
  await cp.goto(clink.replace('https://innovend.net', BASE));
  await cp.click('[data-testid=start-setup]', { timeout: 15000 });
  await cp.waitForSelector('[data-testid=code-popup]'); await cp.waitForTimeout(800);
  // simulate leaving: reload burns it
  cp.on('dialog', (d) => d.accept());
  await cp.reload(); await cp.waitForSelector('text=could not open this invite', { timeout: 15000 });
  log('leaving mid setup -> must restart:', (await cp.textContent('[data-testid=welcome-page] p.text-gray-400')).trim().slice(0, 60));
  // self serve: email me a new link (goes only to the email on file)
  const before = emails().length;
  await cp.click('[data-testid=new-link]');
  await cp.waitForSelector('[data-testid=new-link-msg]', { timeout: 15000 });
  await cp.waitForTimeout(1500);
  const newMail = emails().slice(before).find((e) => /new InnoVend setup link/.test(e.subject));
  log('new link emailed to', newMail && newMail.to.join(','), '| admin alerted:', emails().slice(before).some((e) => /Invite restarted/.test(e.subject)));
  const link3 = newMail.html.match(/href="(https:\/\/innovend\.net\/welcome\?invite=[^"]+)"/)[1].replace(/&amp;/g, '&');
  // old link now dead even for new-link requests (generic answer, no email)
  const b2 = emails().length;
  const old = await cp.evaluate(async (param) => { const r = await fetch('http://127.0.0.1:5001/demo-innovend/us-central1/requestNewOnboardingLink', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ data: { invite: param } }) }); return r.json(); }, decodeURIComponent(clink.split('invite=')[1]));
  await cp.waitForTimeout(1000);
  log('old link request -> generic answer, no email:', !!old.result?.success, emails().length === b2);
  // too fast second request is throttled
  await cp.goto(link3.replace('https://innovend.net', BASE));
  await cp.click('[data-testid=start-setup]', { timeout: 15000 });
  await cp.waitForSelector('[data-testid=code-popup]'); await cp.reload();
  await cp.click('[data-testid=new-link]', { timeout: 15000 });
  await cp.waitForSelector('[data-testid=new-link-msg]', { timeout: 15000 });
  log('second request within a minute:', (await cp.textContent('[data-testid=new-link-msg]')).trim().slice(0, 50));
  // admin resend still works
  await page.selectOption('select[aria-label=Section]', 'onboarding');
  await page.waitForSelector('text=They opened the link', { timeout: 10000 });
  log('admin sees opened-not-finished hint');
  await page.locator('div.p-4:has-text("Sam Staff") button:has-text("Resend")').click();
  await page.waitForSelector('[data-testid=invite-link]', { timeout: 15000 });
  const link4 = (await page.textContent('[data-testid=invite-link]')).trim();
  await page.click('button:has-text("Done")');
  await cp.goto(link4.replace('https://innovend.net', BASE));
  await cp.click('[data-testid=start-setup]', { timeout: 15000 });
  await cp.waitForSelector('[data-testid=code-popup]'); await cp.waitForTimeout(800);
  await cp.fill('input[name=accessCode]', lastCode('sam@rainbow.test')); await cp.click('button:has-text("Continue")');
  await cp.waitForSelector('text=Code confirmed', { timeout: 15000 });
  await cp.fill('input[name=new-password]', 'SamPassword2026!'); await cp.fill('input[name=confirm-password]', 'SamPassword2026!');
  await cp.check('input[name=terms]'); await cp.click('button:has-text("Create my portal")');
  await cp.click('[data-testid=open-portal]', { timeout: 20000 });
  await cp.waitForSelector('[data-testid=client-portal]', { timeout: 15000 }); await cp.waitForTimeout(1500);
  log('client portal loaded, machines visible:', await cp.locator('text=/^VM\\d+/').count());
  await cp.screenshot({ path: `${shots}/09-client-portal.png`, fullPage: true });
  // Documents vault: admin uploads a shared PDF, client sees it; a hidden one stays hidden
  await page.selectOption('select[aria-label=Section]', 'businesses');
  await page.click('text=Rainbow Laundry');
  await page.waitForSelector('[data-testid=admin-documents]');
  const pdf = require('path').join(__dirname, 'test.pdf');
  if (!fs.existsSync(pdf)) {
    const { PDFDocument } = require(require('path').join(__dirname, '../../functions/node_modules/pdf-lib'));
    const d = await PDFDocument.create(); d.addPage([612, 792]).drawText('Test agreement', { x: 60, y: 700, size: 18 });
    fs.writeFileSync(pdf, await d.save());
  }
  await page.setInputFiles('[data-testid=doc-file]', pdf);
  await page.fill('[data-testid=doc-title]', 'Placement Agreement (signed)');
  await page.click('[data-testid=doc-upload]');
  await page.waitForSelector('text=Uploaded. The client can see it now.', { timeout: 20000 });
  await page.setInputFiles('[data-testid=doc-file]', pdf);
  await page.fill('[data-testid=doc-title]', 'Internal pricing notes');
  await page.uncheck('text=Client can see and download it in their portal');
  await page.click('[data-testid=doc-upload]');
  await page.waitForSelector('text=Uploaded (admins only).', { timeout: 20000 });
  await page.screenshot({ path: `${shots}/10-admin-documents.png`, fullPage: true });
  await cp.waitForTimeout(2000);
  await cp.screenshot({ path: `${shots}/11-client-documents.png`, fullPage: true });
  log('client sees shared doc:', await cp.locator('text=Placement Agreement (signed)').count(),
    '| hidden doc visible to client:', await cp.locator('text=Internal pricing notes').count());
  await page.waitForTimeout(1500);
  log('document email to client:', emails().some((e) => e.to.includes('sam@rainbow.test') && /New document/.test(e.subject)));
  // E-signature: admin asks for a signature, client signs in the portal
  await page.setInputFiles('[data-testid=doc-file]', pdf);
  await page.fill('[data-testid=doc-title]', 'Placement Agreement');
  await page.check('text=Client can see and download it in their portal');
  await page.check('[data-testid=doc-needs-signature]');
  await page.click('[data-testid=doc-upload]');
  await page.waitForSelector('text=Uploaded. The client can see it now.', { timeout: 20000 });
  await cp.click('[data-testid=sign-start]', { timeout: 15000 });
  await cp.click('[data-testid=sign-submit]');
  await cp.waitForSelector('text=Please open and read the document first');
  const [popup] = await Promise.all([cp.context().waitForEvent('page').catch(() => null), cp.click('[data-testid=sign-open]')]);
  if (popup) await popup.close();
  await cp.fill('[data-testid=sign-name]', 'Sam Staff');
  await cp.check('[data-testid=sign-agree]');
  await cp.click('[data-testid=sign-submit]');
  await cp.waitForSelector('text=Your signed copy is saved', { timeout: 30000 });
  await cp.screenshot({ path: `${shots}/12-signed.png` });
  await cp.click('button:has-text("Done")');
  await cp.waitForTimeout(2000);
  log('signed copy in client documents:', await cp.locator('text=Placement Agreement (signed)').count() >= 1);
  log('admin sees Signed badge:', await page.locator('[data-testid=admin-documents] >> text=Signed').count() >= 1);
  await page.waitForTimeout(1500);
  log('signature emails:', emails().filter((e) => /Signed: Placement|signed copy/i.test(e.subject)).map((e) => e.to.join(',') + ' | ' + e.subject));
  log('errors:', errors.length ? errors : 'none');
  await browser.close();
})().catch((e) => { console.error('FAILED', e); process.exit(1); });
