// Pure math for Vending Ops (no Firebase, no React) so it can be tested on its own.

// Maryland: tax on vending sales of taxable items is 6% on 94.5% of gross (5.67% of the
// tax-included price). Chips, pretzels, popcorn and nuts sold by vending are exempt.
export const MD_VENDING_TAX = 0.06 * 0.945;
// Card processor fee used for estimates (Nayax, Dec 2026). Editable per visit.
export const DEFAULT_CARD_FEE = 0.0595;

export const money = (n) => { const v = Number(n) || 0; return `${v < -0.004 ? '-' : ''}$${Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`; };
export const pct = (n) => `${((Number(n) || 0) * 100).toFixed(1)}%`;
export const num = (v, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
const DAY = 86400000;

export const unitCost = (p) => {
  if (!p) return 0;
  if (num(p.caseQty) > 0 && num(p.caseCost) > 0) return num(p.caseCost) / num(p.caseQty);
  return num(p.unitCost);
};

// Price in a slot: the slot's own price if set, else the product's.
export const slotPrice = (slot, product) => (num(slot?.price) > 0 ? num(slot.price) : num(product?.price));

// Slot codes for a quick layout: rows A.., columns 1..n -> A1, A2 ... (VendSoft style coil numbers).
export const makeSlotCodes = (rows, cols) => {
  const out = [];
  for (let r = 0; r < Math.min(rows, 26); r++) for (let c = 1; c <= cols; c++) out.push(`${String.fromCharCode(65 + r)}${c}`);
  return out;
};

// One line of a service visit. found = units in the slot on arrival, removed = stale/damaged
// pulled out, added = units loaded. Sold since last visit = last count after the previous visit - found.
export function visitLine(slot, product, found, added, removed = 0) {
  const prev = num(slot?.count);
  const f = Math.max(0, num(found, prev));
  const sold = Math.max(0, prev - f);
  const rem = Math.max(0, Math.min(num(removed), f));
  const after = Math.min(num(slot?.capacity, Infinity), f - rem + Math.max(0, num(added)));
  const price = slotPrice(slot, product);
  const cost = unitCost(product);
  return {
    code: slot.code, productId: slot.productId || '', name: product?.name || '', price, unitCost: cost,
    taxable: !!product?.taxable, before: prev, found: f, sold, removed: rem, added: Math.max(0, after - (f - rem)), after,
    sales: sold * price, cogs: sold * cost,
  };
}

export function visitTotals(lines, cashCollected, cardSales) {
  const expected = lines.reduce((s, l) => s + num(l.sales), 0);
  const cogs = lines.reduce((s, l) => s + num(l.cogs), 0);
  const units = lines.reduce((s, l) => s + num(l.sold), 0);
  const collected = num(cashCollected) + num(cardSales);
  return { expected, cogs, units, collected, variance: collected - expected };
}

// Units per day for each slot from its visit history (needs 2+ visits).
export function slotRates(visits, machineDocId) {
  const vs = visits.filter((v) => v.machineDocId === machineDocId).sort((a, b) => toMs(a.date) - toMs(b.date));
  if (vs.length < 2) return {};
  const first = toMs(vs[0].date);
  const last = toMs(vs[vs.length - 1].date);
  const days = Math.max(1, (last - first) / DAY);
  const sold = {};
  vs.slice(1).forEach((v) => (v.lines || []).forEach((l) => { sold[l.code] = (sold[l.code] || 0) + num(l.sold); }));
  const out = {};
  Object.keys(sold).forEach((k) => { out[k] = sold[k] / days; });
  return out;
}

export const toMs = (v) => {
  if (!v) return 0;
  if (typeof v.toDate === 'function') return v.toDate().getTime();
  if (v.seconds !== undefined) return v.seconds * 1000;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? 0 : d.getTime();
};

// Estimated units in each slot today, using sales rate since the last visit.
export function estimateSlots(planogram, visits, now = Date.now()) {
  const rates = slotRates(visits, planogram.id);
  const since = Math.max(0, (now - toMs(planogram.lastServiced)) / DAY);
  return (planogram.slots || []).map((s) => {
    const rate = rates[s.code] || 0;
    const est = planogram.lastServiced ? Math.max(0, Math.round(num(s.count) - rate * since)) : num(s.count);
    return { ...s, rate, est, low: est <= num(s.reorder, Math.ceil(num(s.par) * 0.3)) };
  });
}

// Machine needs service when any slot is at/below its reorder point, or the service interval has passed.
export function machineDue(planogram, visits, now = Date.now()) {
  const slots = estimateSlots(planogram, visits, now);
  const lowSlots = slots.filter((s) => s.productId && s.low);
  const interval = num(planogram.serviceEveryDays, 7);
  const daysSince = planogram.lastServiced ? (now - toMs(planogram.lastServiced)) / DAY : Infinity;
  const fillUnits = slots.reduce((t, s) => t + Math.max(0, num(s.par) - s.est), 0);
  return { slots, lowSlots, daysSince, overdue: daysSince >= interval, due: lowSlots.length > 0 || daysSince >= interval, fillUnits };
}

// Pick list for a route: units per product to bring each slot up to par, then what to buy
// (needed minus warehouse stock), grouped by supplier, in whole cases.
export function pickList(planograms, visits, productsById, now = Date.now()) {
  const need = {};
  planograms.forEach((pg) => estimateSlots(pg, visits, now).forEach((s) => {
    if (!s.productId) return;
    const n = Math.max(0, num(s.par) - s.est);
    if (n > 0) need[s.productId] = (need[s.productId] || 0) + n;
  }));
  const lines = Object.entries(need).map(([id, units]) => {
    const p = productsById[id] || {};
    const onHand = Math.max(0, num(p.stock));
    const short = Math.max(0, units - onHand);
    const caseQty = num(p.caseQty);
    const cases = short > 0 && caseQty > 0 ? Math.ceil(short / caseQty) : 0;
    return { productId: id, name: p.name || 'Unknown product', supplier: p.supplier || 'Other', units, onHand, short, cases, buyCost: cases * num(p.caseCost) || short * unitCost(p) };
  }).sort((a, b) => a.supplier.localeCompare(b.supplier) || a.name.localeCompare(b.name));
  const bySupplier = {};
  lines.forEach((l) => { (bySupplier[l.supplier] = bySupplier[l.supplier] || []).push(l); });
  return { lines, bySupplier, totalUnits: lines.reduce((t, l) => t + l.units, 0), buyCost: lines.reduce((t, l) => t + l.buyCost, 0) };
}

// Profit report over visits in a date range. Card fee applies to card sales; host commission
// (planogram.commissionPct) applies to gross sales.
export function report(visits, planogramsById, from, to) {
  const inRange = visits.filter((v) => { const t = toMs(v.date); return t >= from && t <= to; });
  const machines = {};
  const products = {};
  const months = {};
  let cash = 0; let card = 0; let fees = 0;
  inRange.forEach((v) => {
    const m = machines[v.machineDocId] || (machines[v.machineDocId] = { id: v.machineDocId, label: v.machineLabel, units: 0, sales: 0, cogs: 0, tax: 0, cash: 0, card: 0, fees: 0, commission: 0, visits: 0 });
    const mon = new Date(toMs(v.date)).toISOString().slice(0, 7);
    const mo = months[mon] || (months[mon] = { month: mon, units: 0, sales: 0, cogs: 0 });
    m.visits += 1;
    const vCard = num(v.cardSales); const vCash = num(v.cashCollected);
    const fee = vCard * num(v.cardFeeRate, DEFAULT_CARD_FEE);
    m.cash += vCash; m.card += vCard; m.fees += fee; cash += vCash; card += vCard; fees += fee;
    let vSales = 0;
    (v.lines || []).forEach((l) => {
      const s = num(l.sold) * num(l.price); const c = num(l.sold) * num(l.unitCost);
      vSales += s;
      m.units += num(l.sold); m.sales += s; m.cogs += c; if (l.taxable) m.tax += s * MD_VENDING_TAX;
      mo.units += num(l.sold); mo.sales += s; mo.cogs += c;
      const key = l.productId || l.name;
      const p = products[key] || (products[key] = { id: key, name: l.name, units: 0, sales: 0, cogs: 0 });
      p.units += num(l.sold); p.sales += s; p.cogs += c;
    });
    m.commission += vSales * num(planogramsById[v.machineDocId]?.commissionPct) / 100;
  });
  const finish = (r) => ({ ...r, gross: r.sales - r.cogs, margin: r.sales ? (r.sales - r.cogs) / r.sales : 0 });
  const machineRows = Object.values(machines).map((m) => {
    const f = finish(m);
    return { ...f, net: f.gross - m.tax - m.fees - m.commission, variance: m.cash + m.card - m.sales };
  }).sort((a, b) => b.sales - a.sales);
  const productRows = Object.values(products).map(finish).sort((a, b) => b.units - a.units);
  const monthRows = Object.values(months).map(finish).sort((a, b) => a.month.localeCompare(b.month));
  const t = machineRows.reduce((a, r) => ({
    units: a.units + r.units, sales: a.sales + r.sales, cogs: a.cogs + r.cogs, tax: a.tax + r.tax, commission: a.commission + r.commission,
  }), { units: 0, sales: 0, cogs: 0, tax: 0, commission: 0 });
  const totals = { ...t, cash, card, fees, gross: t.sales - t.cogs, margin: t.sales ? (t.sales - t.cogs) / t.sales : 0, net: t.sales - t.cogs - t.tax - fees - t.commission, variance: cash + card - t.sales, visits: inRange.length };
  return { machineRows, productRows, monthRows, totals, visits: inRange };
}
