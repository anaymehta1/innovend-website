const { chromium } = require('playwright');
const fs = require('fs');
const BASE = 'http://127.0.0.1:5173';
const shots = '/home/user/testkit/shots';
const log = (...a) => console.log('•', ...a);
const emails = () => fs.existsSync('/tmp/emails.jsonl') ? fs.readFileSync('/tmp/emails.jsonl', 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : [];
(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text().slice(0, 200)); });
  await ctx.addInitScript(() => { localStorage.setItem('cookieConsent', 'accepted'); localStorage.setItem('lastSeenVersion', '1.3.0'); });
  await page.goto(BASE);
  await page.waitForTimeout(2500);
  await page.evaluate(() => localStorage.setItem('viewMode', 'admin'));
  await page.evaluate(() => window.__innovendTest.signIn('admin@innovend.test', 'AdminPass123'));
  await page.waitForSelector('[data-testid=admin-portal]', { timeout: 30000 }).catch(async (e) => { await page.screenshot({ path: shots + '/fail.png' }); throw e; });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${shots}/01-admin-overview-mobile.png`, fullPage: true });
  const errNotes = await page.locator('text=could not load').count();
  log('admin overview loaded; load errors shown:', errNotes);

  // Businesses: edit and save (legacy note should move)
  await page.selectOption('select[aria-label=Section]', 'businesses');
  await page.click('text=Rainbow Laundry');
  await page.waitForSelector('text=Internal notes');
  const noteVal = await page.locator('textarea').first().inputValue();
  log('business legacy note shown in modal:', JSON.stringify(noteVal));
  await page.fill('textarea', 'Pays on time. Gate code 1234');
  await page.click('button:has-text("Save changes")');
  await page.waitForSelector('text=Saved');
  log('business saved');

  // Machine edit
  await page.selectOption('select[aria-label=Section]', 'machines');
  await page.click('text=VM100001');
  await page.click('button:has-text("Today")');
  await page.click('button:has-text("Save changes")');
  await page.waitForSelector('text=Saved');
  log('machine saved');

  // Lead -> onboard
  await page.selectOption('select[aria-label=Section]', 'leads');
  await page.click('text=Westleigh HOA');
  await page.screenshot({ path: `${shots}/02-lead-modal.png` });
  await page.click('button:has-text("Onboard this lead")');
  await page.waitForSelector('text=Onboard a client');
  await page.click('button:has-text("Next")');           // contact prefilled
  await page.click('button:has-text("Next")');           // business new prefilled
  await page.screenshot({ path: `${shots}/03-wizard-machine.png` });
  await page.selectOption('select >> nth=2', 'Lobby').catch(()=>{});
  await page.click('button:has-text("Next")');           // machine
  await page.screenshot({ path: `${shots}/04-wizard-security.png` });
  await page.click('button:has-text("Next")');           // security
  await page.screenshot({ path: `${shots}/05-wizard-review.png` });
  await page.click('button:has-text("Create invite and send email")');
  await page.waitForSelector('[data-testid=access-code]', { timeout: 20000 });
  const code = (await page.textContent('[data-testid=access-code]')).trim();
  await page.screenshot({ path: `${shots}/06-wizard-result.png`, fullPage: true });
  log('invite created, access code:', code);
  const smsHref = await page.locator('a:has-text("Text the code")').getAttribute('href');
  log('sms link starts:', smsHref.slice(0, 40));
  await page.click('button:has-text("Done")');

  await page.waitForTimeout(1500);
  const inv = emails().find((e) => /portal invite/.test(e.subject));
  const link = inv.html.match(/href="(https:\/\/innovend\.net\/welcome\?invite=[^"]+)"/)[1].replace(/&amp;/g, '&');
  log('invite email to', inv.to, '| subject:', inv.subject, '| code in email?', inv.html.includes(code));

  // Client accepts invite (fresh context, desktop)
  const cctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await cctx.addInitScript(() => { localStorage.setItem('cookieConsent', 'accepted'); localStorage.setItem('lastSeenVersion', '1.3.0'); });
  const cp = await cctx.newPage();
  cp.on('pageerror', (e) => errors.push('client pageerror: ' + e.message));
  await cp.goto(link.replace('https://innovend.net', BASE));
  await cp.waitForSelector('text=Welcome, Tom', { timeout: 15000 });
  await cp.screenshot({ path: `${shots}/07-welcome-code.png` });
  await cp.fill('input[name=accessCode]', 'ZZZZZZ');
  await cp.click('button:has-text("Continue")');
  await cp.waitForSelector('text=tries left');
  log('wrong code rejected:', (await cp.textContent('.text-red-300')).trim());
  await cp.fill('input[name=accessCode]', code);
  await cp.click('button:has-text("Continue")');
  await cp.waitForSelector('text=create a password');
  await cp.fill('input[name=new-password]', 'Westleigh2026');
  await cp.fill('input[name=confirm-password]', 'Westleigh2026');
  await cp.check('input[name=terms]');
  await cp.screenshot({ path: `${shots}/08-welcome-details.png`, fullPage: true });
  await cp.click('button:has-text("Create my portal")');
  await cp.waitForSelector('[data-testid=open-portal]', { timeout: 20000 });
  await cp.click('[data-testid=open-portal]');
  await cp.waitForSelector('[data-testid=client-portal]', { timeout: 15000 });
  await cp.waitForTimeout(1500);
  await cp.screenshot({ path: `${shots}/09-client-portal.png`, fullPage: true });
  const machineCount = await cp.locator('text=/^VM\\d+/').count();
  log('client portal loaded, machines visible:', machineCount);

  // Client sends a problem report
  await cp.click('[data-testid=request-issue]');
  await cp.fill('textarea', 'Card reader says declined for everyone');
  await cp.click('button:has-text("Urgent")');
  await cp.click('[data-testid=send-request]');
  await cp.waitForSelector('text=Request sent');
  log('client request sent');

  // Reusing the link fails
  const p2 = await cctx.newPage();
  await p2.goto(link.replace('https://innovend.net', BASE));
  await p2.waitForSelector('text=could not open this invite', { timeout: 15000 });
  log('used link rejected:', (await p2.textContent('[data-testid=welcome-page] p.text-gray-400')).trim());

  // Admin sees request in Inbox and resolves it
  await page.selectOption('select[aria-label=Section]', 'inbox');
  await page.waitForSelector('text=Card reader', { timeout: 10000 }).catch(()=>{});
  await page.click('text=/Problem/ >> nth=0');
  await page.selectOption('select >> nth=-1', 'resolved').catch(async () => {});
  const selects = page.locator('[role=dialog] select');
  await selects.first().selectOption('resolved');
  await page.fill('[role=dialog] textarea', 'Reset the reader, all good now.');
  await page.click('[role=dialog] button:has-text("Save")');
  await page.waitForTimeout(2500);
  await page.selectOption('select[aria-label=Section]', 'onboarding');
  await page.selectOption('select >> nth=1', 'completed').catch(()=>{});
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${shots}/10-admin-onboarding.png`, fullPage: true });
  await page.selectOption('select[aria-label=Section]', 'overview');
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${shots}/11-admin-overview-after.png`, fullPage: true });

  // desktop admin screenshot
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${shots}/12-admin-desktop.png` });

  await cp.waitForTimeout(1500);
  await cp.screenshot({ path: `${shots}/13-client-after-reply.png`, fullPage: true });
  log('client sees admin reply:', await cp.locator('text=Reset the reader').count());

  await page.waitForTimeout(2000);
  log('emails sent:'); emails().forEach((e) => log('   ', e.to.join(','), '|', e.subject));
  log('errors:', errors.length ? errors : 'none');
  await browser.close();
})().catch((e) => { console.error('FAILED', e); process.exit(1); });
