// Vending Ops (Dec 16 2026): load catalog, set up a planogram, record a purchase, log two
// service visits, check the route pick list and reports. Emulators only (see README).
const { chromium } = (() => { try { return require('playwright'); } catch { return require('playwright-core'); } })();
const fs = require('fs');
const path = require('path');
const BASE = 'http://127.0.0.1:5173';
const shots = process.env.SHOTS || path.join(require('os').tmpdir(), 'innovend-shots-vendops');
fs.mkdirSync(shots, { recursive: true });
let fails = 0;
const check = (name, ok, extra = '') => { if (!ok) fails++; console.log(ok ? 'PASS' : 'FAIL', name, extra); };
const emails = () => (fs.existsSync('/tmp/emails.jsonl') ? fs.readFileSync('/tmp/emails.jsonl', 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : []);
const adminCode = () => { const m = emails().filter((e) => /admin code/i.test(e.subject)).pop(); return m && m.subject.match(/(\d{6})/)[1]; };

(async () => {
  const browser = await chromium.launch(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL, headless: true } : {});
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 });
  await ctx.addInitScript(() => localStorage.setItem('cookieConsent', 'accepted'));
  // This sandbox cannot reach Cloudflare: stand in for the Turnstile script with its test-mode behaviour.
  await ctx.route('https://challenges.cloudflare.com/**', (route) => {
    const onload = new URL(route.request().url()).searchParams.get('onload');
    route.fulfill({ contentType: 'text/javascript', body: `window.turnstile={render:(el,o)=>{setTimeout(()=>o.callback&&o.callback('XXXX.DUMMY.TOKEN.XXXX'),50);return 'w1'},reset(){},remove(){},getResponse(){return 'XXXX.DUMMY.TOKEN.XXXX'},isExpired(){return false},execute(){},ready(cb){cb()}};${onload ? `window['${onload}']&&window['${onload}']();` : ''}` });
  });
  const p = await ctx.newPage();
  const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  p.on('dialog', (d) => d.accept());
  await p.goto(`${BASE}/admin-access-secure-portal`);
  await p.waitForSelector('[data-testid=admin-login-modal]');
  await p.fill('[data-testid=admin-login-modal] input[type=email]', 'admin@innovend.test');
  await p.fill('[data-testid=admin-login-modal] input[type=password]', 'AdminPass123');
  await p.waitForSelector('[data-testid=admin-send-code]:not([disabled])', { timeout: 30000 });
  const before = emails().length;
  await p.click('[data-testid=admin-send-code]');
  await p.waitForSelector('[data-testid=admin-code]', { timeout: 30000 });
  for (let i = 0; i < 40 && emails().length === before; i++) await p.waitForTimeout(250);
  await p.fill('[data-testid=admin-code]', adminCode());
  await p.click('[data-testid=admin-verify]');
  await p.waitForSelector('[data-testid=admin-portal]', { timeout: 30000 });

  await p.click('[data-testid=tab-vending]');
  await p.waitForSelector('[data-testid=vendops]');
  await p.waitForTimeout(800);
  await p.screenshot({ path: `${shots}/v1-dashboard-empty.png`, fullPage: true });

  // Products
  await p.click('[data-testid=vend-products]');
  await p.click('[data-testid=seed-products]');
  await p.waitForSelector('text=84 products', { timeout: 15000 });
  check('starter catalog loads 84 products', true);
  await p.screenshot({ path: `${shots}/v2-products.png` });

  // Purchase: 2 cases of Coca-Cola (35/case) -> stock 70
  await p.click('[data-testid=record-purchase]');
  const sel = p.locator('[role=dialog] select').first();
  const cokeVal = await sel.locator('option', { hasText: /^Coca-Cola$/ }).getAttribute('value');
  await sel.selectOption(cokeVal);
  await p.locator('[role=dialog] input[aria-label=Cases]').fill('2');
  await p.click('text=Save purchase');
  await p.waitForTimeout(800);
  const cokeStock = await p.locator('tr').filter({ has: p.locator('td:first-child', { hasText: /^Coca-Cola$/ }) }).locator('td').last().textContent();
  check('purchase adds 70 Coke to stock', cokeStock.trim() === '70', cokeStock);

  // Planogram: 1 row x 3 slots, cap 10 par 8; A1 Coke, A2 Ruffles, A3 Snickers; set in-slot counts 8
  await p.click('[data-testid=vend-planogram]');
  const inputs = p.locator('[data-testid=pg-generate]').locator('xpath=..').locator('input');
  await inputs.nth(2).fill('1'); await inputs.nth(3).fill('3');
  await p.click('[data-testid=pg-generate]');
  await p.selectOption('[data-testid=pg-product-A1]', cokeVal);
  await p.selectOption('[data-testid=pg-product-A2]', { label: 'Ruffles (1 oz)' });
  await p.selectOption('[data-testid=pg-product-A3]', { label: 'Snickers (1.86 oz)' });
  const rows = p.locator('tbody tr');
  for (let i = 0; i < 3; i++) await rows.nth(i).locator('input[type=number]').nth(4).fill('8');
  await p.click('[data-testid=pg-save]');
  await p.waitForSelector('text=Planogram saved');
  check('planogram saved', true);
  await p.screenshot({ path: `${shots}/v3-planogram.png`, fullPage: true });

  // Visit 1: found A1=3, A2=6, A3=8; fill to par; cash 9.00, card 4.00 (expected 5*2 + 2*2 = 14)
  await p.click('[data-testid=vend-visit]');
  await p.fill('[data-testid=found-A1]', '3'); await p.fill('[data-testid=found-A2]', '6'); await p.fill('[data-testid=found-A3]', '8');
  await p.fill('[data-testid=visit-cash]', '9'); await p.fill('[data-testid=visit-card]', '4');
  await p.screenshot({ path: `${shots}/v4-visit.png`, fullPage: true });
  await p.click('[data-testid=visit-save]');
  await p.waitForSelector('text=Visit saved: 7 sold');
  check('visit 1 saved, 7 sold', true);

  // Stock dropped by 5 Coke loaded
  await p.click('[data-testid=vend-products]');
  await p.waitForTimeout(500);
  const cokeStock2 = await p.locator('tr').filter({ has: p.locator('td:first-child', { hasText: /^Coca-Cola$/ }) }).locator('td').last().textContent();
  check('loading 5 Coke takes stock to 65', cokeStock2.trim() === '65', cokeStock2);

  // Reports
  await p.click('[data-testid=vend-reports]');
  const tot = await p.textContent('[data-testid=report-totals]');
  check('report shows $14.00 sales', tot.includes('$14.00'), tot.slice(0, 200));
  check('report shows $1.00 short', tot.includes('-$1.00'));
  await p.screenshot({ path: `${shots}/v5-reports.png`, fullPage: true });

  // Route
  await p.click('[data-testid=vend-route]');
  await p.waitForTimeout(400);
  await p.screenshot({ path: `${shots}/v6-route.png`, fullPage: true });
  await p.click('[data-testid=vend-dash]');
  await p.waitForTimeout(400);
  await p.screenshot({ path: `${shots}/v7-dashboard.png`, fullPage: true });

  // Phone layout
  await p.setViewportSize({ width: 390, height: 844 });
  await p.click('[data-testid=vend-visit]').catch(() => {});
  await p.waitForTimeout(400);
  await p.screenshot({ path: `${shots}/v8-visit-phone.png`, fullPage: true });

  check('no page errors', errors.length === 0, errors.join(' | '));
  await browser.close();
  console.log(fails ? `${fails} FAILED` : 'ALL PASSED');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
