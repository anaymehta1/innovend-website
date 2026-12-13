const { chromium } = require('playwright');
const fs = require('fs');
const BASE = 'http://127.0.0.1:5173';
const log = (...a) => console.log('•', ...a);
const emails = () => fs.readFileSync('/tmp/emails.jsonl', 'utf8').trim().split('\n').map(JSON.parse);
const linkOf = (e) => e.html.match(/href="(https:\/\/innovend\.net\/welcome\?invite=[^"]+)"/)[1].replace('https://innovend.net', BASE);
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.addInitScript(() => { localStorage.setItem('cookieConsent', 'accepted'); localStorage.setItem('lastSeenVersion', '1.3.0'); });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(BASE); await page.waitForTimeout(2500);
  await page.evaluate(() => localStorage.setItem('viewMode', 'admin'));
  await page.evaluate(() => window.__innovendTest.signIn('admin@innovend.test', 'AdminPass123'));
  await page.waitForSelector('[data-testid=admin-portal]', { timeout: 30000 });
  // onboard to existing business with code in email
  await page.click('[data-testid=onboard-button]');
  await page.fill('input[name=firstName]', 'Pat'); await page.fill('input[name=lastName]', 'Lee');
  await page.fill('input[name=email]', 'pat@rainbow.test'); await page.fill('input[name=phone]', '3015550000');
  await page.click('button:has-text("Next")');
  await page.click('button:has-text("Existing")');
  await page.selectOption('[role=dialog] select', { label: 'Rainbow Laundry (Rockville)' });
  await page.click('button:has-text("Next")');
  await page.uncheck('[role=dialog] input[type=checkbox]');
  await page.click('button:has-text("Next")');
  await page.click('text=Put it in the email');
  await page.click('button:has-text("Next")');
  await page.click('button:has-text("Create invite and send email")');
  await page.waitForSelector('[data-testid=access-code]');
  const code1 = (await page.textContent('[data-testid=access-code]')).trim();
  await page.click('button:has-text("Done")');
  await page.waitForTimeout(1000);
  const e1 = emails().filter((e) => e.to[0] === 'pat@rainbow.test').pop();
  log('code included in email when chosen:', e1.html.includes(code1));
  // resend
  await page.click('[data-testid=tab-onboarding]');
  await page.click('button:has-text("Resend")');
  await page.waitForSelector('[data-testid=access-code]');
  const code2 = (await page.textContent('[data-testid=access-code]')).trim();
  await page.screenshot({ path: 'shots/20-resend.png' });
  await page.click('button:has-text("Done")');
  await page.waitForTimeout(1000);
  const e2 = emails().filter((e) => e.to[0] === 'pat@rainbow.test').pop();
  log('resend issued new code:', code1 !== code2, '| new email subject:', e2.subject);
  const p = await ctx.newPage();
  await p.goto(linkOf(e1));
  await p.waitForSelector('text=could not open this invite');
  log('old link after resend rejected: yes');
  await p.goto(linkOf(e2));
  await p.waitForSelector('text=Welcome, Pat');
  log('new link works: yes');
  // revoke
  await page.bringToFront();
  await page.click('button:has-text("Cancel") >> nth=0');
  await page.click('button:has-text("Tap again to confirm")');
  await page.waitForTimeout(1500);
  await p.goto(linkOf(e2));
  await p.waitForSelector('text=could not open this invite');
  log('revoked link rejected:', (await p.textContent('[data-testid=welcome-page] p.text-gray-400')).trim());
  // disable Tom
  await page.click('[data-testid=tab-clients]');
  await page.click('text=Tom Nagel');
  await page.click('button:has-text("Disable access")');
  await page.waitForSelector('text=Portal access disabled');
  log('Tom disabled');
  const r = await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'tom@westleigh.test', password: 'Westleigh2026', returnSecureToken: true }) }).then((x) => x.json());
  log('Tom sign in after disable:', r.error ? r.error.message : 'ALLOWED (bad)');
  await page.click('button:has-text("Restore access")');
  await page.waitForSelector('text=Access restored');
  log('Tom restored');
  // analytics + security + settings tabs render
  for (const t of ['analytics', 'security', 'settings']) {
    await page.click(`[data-testid=tab-${t}]`); await page.waitForTimeout(1500);
    log(`tab ${t}: errors shown =`, await page.locator('.text-red-300').count());
  }
  await page.screenshot({ path: 'shots/21-settings.png', fullPage: true });
  log('page errors:', errors.length ? errors : 'none');
  await browser.close();
})().catch((e) => { console.error('FAILED', e); process.exit(1); });
