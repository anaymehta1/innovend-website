// Vending Ops: InnoVend's own route and inventory manager inside the admin portal (admin only).
// Products and warehouse stock, planograms per machine, service visits (counts, refills, cash
// and card collections), route pick lists, and profit reports. Data: vendProducts,
// vendPlanograms (doc id = machines doc id), vendVisits, vendPurchases.
import React, { useEffect, useMemo, useState } from 'react';
import {
  collection, doc, onSnapshot, setDoc, addDoc, updateDoc, deleteDoc, writeBatch, increment, serverTimestamp, Timestamp,
} from 'firebase/firestore';
import {
  Package, ClipboardList, Grid3x3, Route, BarChart3, LayoutDashboard, Plus, Download, Trash2, Printer, MapPin,
  AlertTriangle, ShoppingCart, RefreshCw, Search,
} from 'lucide-react';
import { db } from '../services/firebase';
import {
  Modal, Field, Input, Select, Button, Badge, Card, Empty, ErrorNote, fmtDate, toInputDate, friendlyError, exportCsv, cx, machineLabel,
} from './ui';
import STARTER_PRODUCTS from './vendCatalog';
import {
  money, pct, num, unitCost, slotPrice, makeSlotCodes, visitLine, visitTotals, estimateSlots, machineDue, pickList, report,
  DEFAULT_CARD_FEE, MD_VENDING_TAX, toMs,
} from './vendCalc';

const SUBTABS = [
  { id: 'dash', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'visit', label: 'Service visit', icon: ClipboardList },
  { id: 'route', label: 'Route & pick list', icon: Route },
  { id: 'planogram', label: 'Planograms', icon: Grid3x3 },
  { id: 'products', label: 'Products & stock', icon: Package },
  { id: 'reports', label: 'Reports', icon: BarChart3 },
];

function useCol(name) {
  const [s, setS] = useState({ items: [], loading: true, error: '' });
  useEffect(() => onSnapshot(collection(db, name),
    (snap) => setS({ items: snap.docs.map((d) => ({ id: d.id, ...d.data() })), loading: false, error: '' }),
    (e) => setS({ items: [], loading: false, error: friendlyError(e) })), [name]);
  return s;
}

const dateFromInput = (v) => {
  const today = toInputDate(new Date());
  return v === today || !v ? new Date() : new Date(`${v}T12:00:00`);
};
const machineAddress = (m, biz) => {
  const l = m?.location?.address ? m.location : biz?.primaryLocation;
  return l ? [l.address, l.city, l.state, l.zip].filter(Boolean).join(', ') : '';
};

function Stat({ label, value, sub, tone = 'blue' }) {
  const tones = { blue: 'border-blue-400/30 text-blue-300', green: 'border-green-400/30 text-green-300', yellow: 'border-yellow-400/30 text-yellow-300', red: 'border-red-400/30 text-red-300' };
  return (
    <div className={cx('bg-slate-800/60 p-4 rounded-xl border', tones[tone])}>
      <p className="text-xs text-gray-400">{label}</p>
      <p className="text-2xl font-bold text-white">{value}</p>
      {sub && <p className="text-xs mt-0.5">{sub}</p>}
    </div>
  );
}

function Table({ cols, rows, empty, rowKey = (r) => r.id, onRow }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead><tr className="text-left text-xs text-gray-400 border-b border-gray-700">{cols.map((c) => <th key={c.label} className={cx('px-3 py-2 font-semibold whitespace-nowrap', c.right && 'text-right')}>{c.label}</th>)}</tr></thead>
        <tbody>
          {rows.length === 0 && <tr><td colSpan={cols.length} className="px-3 py-6 text-center text-gray-500">{empty || 'Nothing yet'}</td></tr>}
          {rows.map((r) => (
            <tr key={rowKey(r)} onClick={onRow ? () => onRow(r) : undefined} className={cx('border-b border-gray-700/50 last:border-0', onRow && 'cursor-pointer hover:bg-slate-800/80')}>
              {cols.map((c) => <td key={c.label} className={cx('px-3 py-2 align-middle', c.right && 'text-right tabular-nums', c.className)}>{c.get(r)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const small = '!py-1.5 !px-2 text-sm';

export default function VendOps({ machines, businesses, flash, me }) {
  const [sub, setSub] = useState(() => sessionStorage.getItem('vendSub') || 'dash');
  const [visitFor, setVisitFor] = useState('');
  useEffect(() => { sessionStorage.setItem('vendSub', sub); }, [sub]);
  const products = useCol('vendProducts');
  const planogramDocs = useCol('vendPlanograms');
  const visits = useCol('vendVisits');

  const productsById = useMemo(() => Object.fromEntries(products.items.map((p) => [p.id, p])), [products.items]);
  const liveMachines = useMemo(() => machines.items.filter((m) => m.status !== 'removed').sort((a, b) => (a.machineId || '').localeCompare(b.machineId || '')), [machines.items]);
  const planograms = useMemo(() => liveMachines.map((m) => {
    const pg = planogramDocs.items.find((p) => p.id === m.id) || { id: m.id, slots: [] };
    return { ...pg, machine: m, label: machineLabel(m), business: businesses.items.find((b) => b.id === m.businessId) };
  }), [liveMachines, planogramDocs.items, businesses.items]);
  const planogramsById = useMemo(() => Object.fromEntries(planograms.map((p) => [p.id, p])), [planograms]);

  const error = products.error || planogramDocs.error || visits.error;
  const loading = products.loading || planogramDocs.loading || visits.loading || machines.loading;
  const ctx = { products, productsById, planograms, planogramsById, visits: visits.items, flash, me, businesses, liveMachines, setSub, setVisitFor };

  return (
    <div data-testid="vendops">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div>
          <h2 className="text-xl font-bold">Vending Ops</h2>
          <p className="text-xs text-gray-400">Machines, planograms, restocking, collections and profit. Admin only, never shown to clients.</p>
        </div>
      </div>
      <div className="flex gap-1.5 mb-5 overflow-x-auto pb-1">
        {SUBTABS.map((t) => (
          <button key={t.id} onClick={() => setSub(t.id)} data-testid={`vend-${t.id}`}
            className={cx('px-3 py-2 rounded-lg text-sm font-semibold whitespace-nowrap flex items-center gap-1.5 border',
              sub === t.id ? 'bg-blue-500/20 border-blue-400/50 text-blue-200' : 'border-gray-700 text-gray-400 hover:text-white')}>
            <t.icon className="w-4 h-4" /> {t.label}
          </button>
        ))}
      </div>
      <ErrorNote>{error && `Could not load Vending Ops data: ${error}`}</ErrorNote>
      {loading ? <Card className="p-8 text-center text-gray-400"><RefreshCw className="w-5 h-5 animate-spin inline mr-2" />Loading...</Card> : (
        <>
          {sub === 'dash' && <Dashboard {...ctx} />}
          {sub === 'visit' && <VisitForm {...ctx} initial={visitFor} />}
          {sub === 'route' && <RoutePlanner {...ctx} />}
          {sub === 'planogram' && <Planograms {...ctx} />}
          {sub === 'products' && <Products {...ctx} />}
          {sub === 'reports' && <Reports {...ctx} />}
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Dashboard
// ---------------------------------------------------------------------------
function Dashboard({ products, productsById, planograms, planogramsById, visits, liveMachines, setSub, setVisitFor }) {
  const [now] = useState(() => Date.now());
  const r30 = report(visits, planogramsById, now - 30 * 86400000, now);
  const status = planograms.map((pg) => ({ pg, ...machineDue(pg, visits, now) }));
  const setUp = status.filter((s) => (s.pg.slots || []).length > 0);
  const due = setUp.filter((s) => s.due);
  const usedIds = new Set(planograms.flatMap((p) => (p.slots || []).map((s) => s.productId)).filter(Boolean));
  const lowStock = [...usedIds].map((id) => productsById[id]).filter(Boolean).filter((p) => num(p.stock) < Math.max(1, num(p.caseQty) / 2));
  const recent = [...visits].sort((a, b) => toMs(b.date) - toMs(a.date)).slice(0, 6);
  const start = (id) => { setVisitFor(id); setSub('visit'); };

  const steps = [
    { done: liveMachines.length > 0, text: 'Add machines in the Machines tab (VM101 and up).' },
    { done: products.items.length > 0, text: 'Load the starter product catalog in Products & stock.' },
    { done: setUp.length > 0, text: 'Set up a planogram for each machine: which product sits in which slot, capacity and par.' },
    { done: visits.length > 0, text: 'Log a service visit each time you restock: count what is left, what you add, cash and card collected.' },
  ];
  return (
    <div className="space-y-5">
      {steps.some((s) => !s.done) && (
        <Card className="p-4">
          <p className="font-semibold mb-2">Getting started</p>
          <ol className="space-y-1 text-sm">{steps.map((s, i) => <li key={i} className={s.done ? 'text-green-300' : 'text-gray-300'}>{s.done ? '✓' : `${i + 1}.`} {s.text}</li>)}</ol>
        </Card>
      )}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Stat label="Sales, last 30 days" value={money(r30.totals.sales)} sub={`${r30.totals.units} items sold`} />
        <Stat label="Gross profit, 30 days" value={money(r30.totals.gross)} sub={`${pct(r30.totals.margin)} margin`} tone="green" />
        <Stat label="Net after tax, fees, commission" value={money(r30.totals.net)} sub={`${r30.totals.visits} visits`} tone="green" />
        <Stat label="Machines due for service" value={`${due.length} / ${setUp.length}`} tone={due.length ? 'yellow' : 'blue'} sub={due.length ? 'Plan a route' : 'All good'} />
      </div>
      <div className="grid lg:grid-cols-2 gap-5">
        <Card>
          <div className="p-4 border-b border-gray-700 flex justify-between items-center"><p className="font-semibold">Due for service</p>{due.length > 0 && <Button variant="secondary" className={small} onClick={() => setSub('route')}><Route className="w-4 h-4" /> Route</Button>}</div>
          <Table rows={status.filter((s) => s.due || !(s.pg.slots || []).length)} rowKey={(s) => s.pg.id} empty="Nothing due. Machines show here when a slot runs low or the service interval passes."
            cols={[
              { label: 'Machine', get: (s) => <span className="font-mono">{s.pg.label}</span> },
              { label: 'Why', get: (s) => (!(s.pg.slots || []).length ? <span className="text-gray-500">No planogram yet</span> : <span className="text-yellow-300">{s.lowSlots.length ? `${s.lowSlots.length} low slots` : ''}{s.lowSlots.length && s.overdue ? ', ' : ''}{s.overdue ? (Number.isFinite(s.daysSince) ? `${Math.floor(s.daysSince)} days since visit` : 'never serviced') : ''}</span>) },
              { label: 'To fill', right: true, get: (s) => (s.pg.slots || []).length ? s.fillUnits : '' },
              { label: '', get: (s) => ((s.pg.slots || []).length ? <Button className={small} onClick={() => start(s.pg.id)}>Start visit</Button> : <Button variant="secondary" className={small} onClick={() => setSub('planogram')}>Set up</Button>) },
            ]} />
        </Card>
        <Card>
          <div className="p-4 border-b border-gray-700"><p className="font-semibold">Low warehouse stock</p><p className="text-xs text-gray-500">Products in a planogram with under half a case at home.</p></div>
          <Table rows={lowStock} empty="Stock looks fine." cols={[
            { label: 'Product', get: (p) => p.name }, { label: 'Supplier', get: (p) => p.supplier },
            { label: 'On hand', right: true, get: (p) => <span className="text-yellow-300">{num(p.stock)}</span> },
          ]} />
        </Card>
      </div>
      <Card>
        <div className="p-4 border-b border-gray-700"><p className="font-semibold">Recent visits</p></div>
        <Table rows={recent} empty="No visits logged yet." cols={[
          { label: 'Date', get: (v) => fmtDate(v.date) }, { label: 'Machine', get: (v) => <span className="font-mono">{v.machineLabel}</span> },
          { label: 'Sold', right: true, get: (v) => v.unitsSold }, { label: 'Expected', right: true, get: (v) => money(v.expectedSales) },
          { label: 'Collected', right: true, get: (v) => money(num(v.cashCollected) + num(v.cardSales)) },
          { label: 'Over / short', right: true, get: (v) => <Variance v={num(v.cashCollected) + num(v.cardSales) - num(v.expectedSales)} /> },
        ]} />
      </Card>
    </div>
  );
}

const Variance = ({ v }) => <span className={Math.abs(v) < 0.01 ? 'text-gray-400' : v > 0 ? 'text-green-300' : 'text-red-300'}>{v > 0 ? '+' : ''}{money(v)}</span>;

// ---------------------------------------------------------------------------
// Service visit: count, refill, collect
// ---------------------------------------------------------------------------
function VisitForm({ planograms, productsById, visits, flash, me, initial }) {
  const ready = planograms.filter((p) => (p.slots || []).length > 0);
  const [machineId, setMachineId] = useState(initial && ready.some((p) => p.id === initial) ? initial : (ready[0]?.id || ''));
  const pg = ready.find((p) => p.id === machineId);
  const est = useMemo(() => (pg ? estimateSlots(pg, visits) : []), [pg, visits]);
  const [date, setDate] = useState(toInputDate(new Date()));
  const [rows, setRows] = useState({});
  const [cash, setCash] = useState('');
  const [card, setCard] = useState('');
  const [fee, setFee] = useState((DEFAULT_CARD_FEE * 100).toFixed(2));
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  if (!ready.length) return <Card><Empty icon={Grid3x3} title="No planograms yet" text="Set up a planogram for a machine first, then log visits here." /></Card>;

  const slots = (pg?.slots || []).filter((s) => s.productId);
  const lines = slots.map((s) => {
    const r = rows[s.code] || {};
    const found = r.found === undefined || r.found === '' ? num(s.count) : num(r.found);
    const added = r.added === undefined || r.added === '' ? Math.max(0, num(s.par) - (found - num(r.removed))) : num(r.added);
    return visitLine(s, productsById[s.productId], found, added, r.removed);
  });
  const t = visitTotals(lines, cash, card);
  const set = (code, k, v) => setRows((x) => ({ ...x, [code]: { ...x[code], [k]: v } }));
  const fillAll = () => setRows((x) => { const n = { ...x }; slots.forEach((s) => { n[s.code] = { ...n[s.code], added: '' }; }); return n; });
  const noFill = () => setRows((x) => { const n = { ...x }; slots.forEach((s) => { n[s.code] = { ...n[s.code], added: '0' }; }); return n; });

  const save = async () => {
    setErr('');
    if (cash === '' && card === '') { setErr('Enter cash collected and card sales (0 if none).'); return; }
    setBusy(true);
    try {
      const when = Timestamp.fromDate(dateFromInput(date));
      const batch = writeBatch(db);
      const ref = doc(collection(db, 'vendVisits'));
      batch.set(ref, {
        machineDocId: pg.id, machineLabel: pg.label, date: when, lines,
        unitsSold: t.units, expectedSales: t.expected, cogs: t.cogs,
        cashCollected: num(cash), cardSales: num(card), cardFeeRate: num(fee) / 100, notes: notes.trim(),
        createdAt: serverTimestamp(), createdBy: me?.uid || null,
      });
      const after = Object.fromEntries(lines.map((l) => [l.code, l.after]));
      batch.set(doc(db, 'vendPlanograms', pg.id), {
        slots: (pg.slots || []).map((s) => (after[s.code] !== undefined ? { ...s, count: after[s.code] } : s)),
        lastServiced: when, updatedAt: serverTimestamp(),
      }, { merge: true });
      const used = {};
      lines.forEach((l) => { if (l.productId && l.added) used[l.productId] = (used[l.productId] || 0) + l.added; });
      Object.entries(used).forEach(([id, n]) => { if (productsById[id]) batch.update(doc(db, 'vendProducts', id), { stock: increment(-n) }); });
      await batch.commit();
      flash(`Visit saved: ${t.units} sold, ${money(t.collected)} collected`);
      setRows({}); setCash(''); setCard(''); setNotes('');
    } catch (e) { setErr(friendlyError(e)); } finally { setBusy(false); }
  };

  return (
    <div className="space-y-4">
      <Card className="p-4 grid sm:grid-cols-3 gap-3">
        <Field label="Machine"><Select value={machineId} onChange={(e) => { setMachineId(e.target.value); setRows({}); setCash(''); setCard(''); setNotes(''); setErr(''); }} data-testid="visit-machine">{ready.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</Select></Field>
        <Field label="Visit date"><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        <div className="text-xs text-gray-400 self-end pb-2">Last visit: {pg?.lastServiced ? fmtDate(pg.lastServiced) : 'never'}{pg?.business ? ` · ${pg.business.businessName}` : ''}</div>
      </Card>
      <Card>
        <div className="p-4 border-b border-gray-700 flex flex-wrap gap-2 justify-between items-center">
          <p className="text-sm text-gray-300">Count each slot <b>before</b> refilling. Sold = last count after previous visit minus what you find. Added defaults to fill to par.</p>
          <div className="flex gap-2"><Button variant="secondary" className={small} onClick={fillAll}>Fill all to par</Button><Button variant="ghost" className={small} onClick={noFill}>Count only</Button></div>
        </div>
        <div className="sm:hidden divide-y divide-gray-700/60">
          {lines.map((l, i) => (
            <div key={l.code} className="p-3">
              <div className="flex justify-between text-sm"><span><span className="font-mono mr-2">{l.code}</span>{l.name}</span><span className="text-gray-400">{money(l.price)}</span></div>
              <p className="text-xs text-gray-500 mb-2">Last count {l.before} · est. now {est.find((e) => e.code === l.code)?.est} · par {num(slots[i].par)}</p>
              <div className="grid grid-cols-3 gap-2 text-xs text-gray-400">
                <label>Found<Input type="number" min="0" inputMode="numeric" className={small} placeholder={String(l.before)} value={rows[l.code]?.found ?? ''} onChange={(e) => set(l.code, 'found', e.target.value)} /></label>
                <label>Pulled<Input type="number" min="0" inputMode="numeric" className={small} placeholder="0" value={rows[l.code]?.removed ?? ''} onChange={(e) => set(l.code, 'removed', e.target.value)} /></label>
                <label>Added<Input type="number" min="0" inputMode="numeric" className={small} placeholder={String(l.added)} value={rows[l.code]?.added ?? ''} onChange={(e) => set(l.code, 'added', e.target.value)} /></label>
              </div>
              <p className="text-xs mt-1.5">Sold <b>{l.sold}</b> · after {l.after} · {money(l.sales)}</p>
            </div>
          ))}
        </div>
        <div className="hidden sm:block">
        <Table rows={lines.map((l, i) => ({ ...l, id: l.code, slot: slots[i], est: est.find((e) => e.code === l.code)?.est }))} cols={[
          { label: 'Slot', get: (l) => <span className="font-mono">{l.code}</span> },
          { label: 'Product', get: (l) => <span>{l.name}<span className="block text-xs text-gray-500">{money(l.price)} · par {num(l.slot.par)} / cap {num(l.slot.capacity)}</span></span> },
          { label: 'Last count', right: true, get: (l) => l.before },
          { label: 'Est. now', right: true, get: (l) => <span className="text-gray-400">{l.est}</span> },
          { label: 'Found', get: (l) => <Input type="number" min="0" inputMode="numeric" className={cx(small, 'w-20')} placeholder={String(l.before)} value={rows[l.code]?.found ?? ''} onChange={(e) => set(l.code, 'found', e.target.value)} data-testid={`found-${l.code}`} /> },
          { label: 'Sold', right: true, get: (l) => <b>{l.sold}</b> },
          { label: 'Pulled', get: (l) => <Input type="number" min="0" inputMode="numeric" className={cx(small, 'w-16')} placeholder="0" value={rows[l.code]?.removed ?? ''} onChange={(e) => set(l.code, 'removed', e.target.value)} /> },
          { label: 'Added', get: (l) => <Input type="number" min="0" inputMode="numeric" className={cx(small, 'w-20')} placeholder={String(l.added)} value={rows[l.code]?.added ?? ''} onChange={(e) => set(l.code, 'added', e.target.value)} /> },
          { label: 'After', right: true, get: (l) => l.after },
          { label: 'Sales', right: true, get: (l) => money(l.sales) },
        ]} />
        </div>
      </Card>
      <Card className="p-4 grid sm:grid-cols-4 gap-3">
        <Field label="Cash collected ($)" hint="Bills + coins from the box"><Input type="number" step="0.01" min="0" value={cash} onChange={(e) => setCash(e.target.value)} data-testid="visit-cash" /></Field>
        <Field label="Card sales ($)" hint="From the card reader report since last visit"><Input type="number" step="0.01" min="0" value={card} onChange={(e) => setCard(e.target.value)} data-testid="visit-card" /></Field>
        <Field label="Card fee (%)"><Input type="number" step="0.01" value={fee} onChange={(e) => setFee(e.target.value)} /></Field>
        <Field label="Notes"><Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Jams, refunds, host requests..." /></Field>
        <div className="sm:col-span-4 grid grid-cols-2 sm:grid-cols-5 gap-3 text-sm">
          <div><p className="text-gray-400 text-xs">Items sold</p><p className="font-bold">{t.units}</p></div>
          <div><p className="text-gray-400 text-xs">Expected sales</p><p className="font-bold">{money(t.expected)}</p></div>
          <div><p className="text-gray-400 text-xs">Collected</p><p className="font-bold">{money(t.collected)}</p></div>
          <div><p className="text-gray-400 text-xs">Over / short</p><p className="font-bold"><Variance v={t.variance} /></p></div>
          <div><p className="text-gray-400 text-xs">Items loaded</p><p className="font-bold">{lines.reduce((s, l) => s + l.added, 0)}</p></div>
        </div>
        <div className="sm:col-span-4"><ErrorNote>{err}</ErrorNote></div>
        <div className="sm:col-span-4 flex justify-end"><Button onClick={save} loading={busy} data-testid="visit-save">Save visit</Button></div>
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Route & pick list
// ---------------------------------------------------------------------------
function RoutePlanner({ planograms, productsById, visits }) {
  const ready = planograms.filter((p) => (p.slots || []).length > 0);
  const [picked, setPicked] = useState(() => new Set(ready.filter((p) => machineDue(p, visits).due).map((p) => p.id)));
  const chosen = ready.filter((p) => picked.has(p.id));
  const pl = pickList(chosen, visits, productsById);
  const addrs = chosen.map((p) => machineAddress(p.machine, p.business)).filter(Boolean);
  const mapUrl = addrs.length ? `https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=${encodeURIComponent(addrs[addrs.length - 1])}${addrs.length > 1 ? `&waypoints=${encodeURIComponent(addrs.slice(0, -1).join('|'))}` : ''}` : '';
  const toggle = (id) => setPicked((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });

  if (!ready.length) return <Card><Empty icon={Route} title="No planograms yet" text="Routes are built from machine planograms." /></Card>;
  return (
    <div className="space-y-4 print:text-black">
      <Card>
        <div className="p-4 border-b border-gray-700 flex flex-wrap gap-2 justify-between items-center">
          <p className="font-semibold">Stops ({chosen.length})</p>
          <div className="flex gap-2 print:hidden">
            {mapUrl && <a href={mapUrl} target="_blank" rel="noopener noreferrer"><Button variant="secondary" className={small}><MapPin className="w-4 h-4" /> Directions</Button></a>}
            <Button variant="secondary" className={small} onClick={() => window.print()}><Printer className="w-4 h-4" /> Print</Button>
          </div>
        </div>
        <Table rows={ready.map((p) => ({ ...p, st: machineDue(p, visits) }))} cols={[
          { label: '', get: (p) => <input type="checkbox" checked={picked.has(p.id)} onChange={() => toggle(p.id)} className="w-4 h-4" aria-label={`Include ${p.label}`} /> },
          { label: 'Machine', get: (p) => <span className="font-mono">{p.label}</span> },
          { label: 'Address', get: (p) => <span className="text-gray-300">{machineAddress(p.machine, p.business) || <span className="text-yellow-300">No address</span>}</span> },
          { label: 'Status', get: (p) => (p.st.due ? <Badge color="yellow">due</Badge> : <Badge color="green">ok</Badge>) },
          { label: 'Units to fill', right: true, get: (p) => p.st.fillUnits },
        ]} />
      </Card>
      <Card>
        <div className="p-4 border-b border-gray-700">
          <p className="font-semibold flex items-center gap-2"><ShoppingCart className="w-4 h-4" /> Pick list and shopping list</p>
          <p className="text-xs text-gray-500">Units to bring each slot to par (estimated from sales rate), less stock at home. Buy = whole cases. Est. buy cost {money(pl.buyCost)}.</p>
        </div>
        {Object.keys(pl.bySupplier).length === 0 && <p className="p-4 text-sm text-gray-500">Nothing to pick for the selected stops.</p>}
        {Object.entries(pl.bySupplier).map(([supplier, lines]) => (
          <div key={supplier}>
            <p className="px-4 pt-3 text-sm font-semibold text-cyan-300">{supplier}</p>
            <Table rows={lines} rowKey={(l) => l.productId} cols={[
              { label: 'Product', get: (l) => l.name }, { label: 'Load', right: true, get: (l) => l.units },
              { label: 'At home', right: true, get: (l) => l.onHand },
              { label: 'Buy', right: true, get: (l) => (l.short ? <span className="text-yellow-300">{l.cases ? `${l.cases} case${l.cases > 1 ? 's' : ''}` : `${l.short} units`}</span> : <span className="text-gray-500">none</span>) },
              { label: 'Cost', right: true, get: (l) => (l.buyCost ? money(l.buyCost) : '') },
            ]} />
          </div>
        ))}
        {pl.lines.length > 0 && <div className="p-4 flex justify-end print:hidden"><Button variant="secondary" className={small} onClick={() => exportCsv(pl.lines, 'pick-list', [
          { label: 'Supplier', get: (l) => l.supplier }, { label: 'Product', get: (l) => l.name }, { label: 'Load units', get: (l) => l.units },
          { label: 'At home', get: (l) => l.onHand }, { label: 'Buy cases', get: (l) => l.cases }, { label: 'Est cost', get: (l) => l.buyCost.toFixed(2) },
        ])}><Download className="w-4 h-4" /> CSV</Button></div>}
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Planograms
// ---------------------------------------------------------------------------
function Planograms({ planograms, products, productsById, flash }) {
  const [id, setId] = useState(planograms[0]?.id || '');
  const pg = planograms.find((p) => p.id === id);
  if (!planograms.length) return <Card><Empty icon={Grid3x3} title="No machines yet" text="Add machines in the Machines tab first." /></Card>;
  return (
    <div className="space-y-4">
      <Card className="p-4 flex flex-wrap gap-3 items-end">
        <Field label="Machine" className="min-w-[220px]"><Select value={id} onChange={(e) => setId(e.target.value)} data-testid="pg-machine">{planograms.map((p) => <option key={p.id} value={p.id}>{p.label}{(p.slots || []).length ? ` · ${p.slots.length} slots` : ' · not set up'}</option>)}</Select></Field>
      </Card>
      {pg && <PlanogramEditor key={pg.id} pg={pg} products={products.items} productsById={productsById} flash={flash} />}
    </div>
  );
}

function PlanogramEditor({ pg, products, productsById, flash }) {
  const [slots, setSlots] = useState(() => (pg.slots || []).map((s) => ({ ...s })));
  const [every, setEvery] = useState(String(pg.serviceEveryDays ?? 7));
  const [commission, setCommission] = useState(String(pg.commissionPct ?? 0));
  const [layout, setLayout] = useState({ rows: 6, cols: 8, capacity: 10, par: 8 });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const active = products.filter((p) => p.active !== false).sort((a, b) => (a.category || '').localeCompare(b.category || '') || a.name.localeCompare(b.name));
  const cats = [...new Set(active.map((p) => p.category || 'Other'))];
  const upd = (i, k, v) => setSlots((s) => s.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  const generate = () => {
    if (slots.length && !window.confirm('Replace the current slots with a new blank layout?')) return;
    setSlots(makeSlotCodes(num(layout.rows), num(layout.cols)).map((code) => ({ code, productId: '', capacity: num(layout.capacity), par: num(layout.par), reorder: Math.ceil(num(layout.par) * 0.3), count: 0, price: '' })));
  };
  const save = async () => {
    setErr('');
    const codes = slots.map((s) => s.code.trim().toUpperCase());
    if (codes.some((c) => !c)) { setErr('Every slot needs a code (A1, A2...).'); return; }
    if (new Set(codes).size !== codes.length) { setErr('Two slots have the same code.'); return; }
    setBusy(true);
    try {
      await setDoc(doc(db, 'vendPlanograms', pg.id), {
        machineId: pg.machine.machineId || '', serviceEveryDays: num(every, 7), commissionPct: num(commission),
        slots: slots.map((s, i) => ({ code: codes[i], productId: s.productId || '', price: s.price === '' || s.price === undefined ? null : num(s.price), capacity: num(s.capacity), par: Math.min(num(s.par), num(s.capacity) || Infinity), reorder: num(s.reorder), count: num(s.count) })),
        updatedAt: serverTimestamp(),
      }, { merge: true });
      flash('Planogram saved');
    } catch (e) { setErr(friendlyError(e)); } finally { setBusy(false); }
  };
  const filled = slots.filter((s) => s.productId);
  const avgMargin = filled.length ? filled.reduce((t, s) => { const p = productsById[s.productId]; const pr = slotPrice(s, p); return t + (pr ? (pr - unitCost(p)) / pr : 0); }, 0) / filled.length : 0;

  return (
    <Card>
      <div className="p-4 border-b border-gray-700 grid sm:grid-cols-6 gap-3 items-end">
        <Field label="Service every (days)"><Input type="number" min="1" value={every} onChange={(e) => setEvery(e.target.value)} /></Field>
        <Field label="Host commission (%)" hint="0 for free placement"><Input type="number" min="0" step="0.5" value={commission} onChange={(e) => setCommission(e.target.value)} /></Field>
        <Field label="Rows"><Input type="number" min="1" max="26" value={layout.rows} onChange={(e) => setLayout({ ...layout, rows: e.target.value })} /></Field>
        <Field label="Slots per row"><Input type="number" min="1" max="20" value={layout.cols} onChange={(e) => setLayout({ ...layout, cols: e.target.value })} /></Field>
        <Field label="Capacity / par"><div className="flex gap-1"><Input type="number" value={layout.capacity} onChange={(e) => setLayout({ ...layout, capacity: e.target.value })} /><Input type="number" value={layout.par} onChange={(e) => setLayout({ ...layout, par: e.target.value })} /></div></Field>
        <Button variant="secondary" onClick={generate} data-testid="pg-generate">Make layout</Button>
      </div>
      {!products.length && <p className="p-4 text-sm text-yellow-300">Load products in Products & stock first, so slots can be filled.</p>}
      <Table rows={slots.map((s, i) => ({ ...s, i, id: `${i}` }))} empty="No slots. Make a layout above or add slots one by one." cols={[
        { label: 'Slot', get: (s) => <Input className={cx(small, 'w-16 font-mono')} value={s.code} onChange={(e) => upd(s.i, 'code', e.target.value)} /> },
        { label: 'Product', get: (s) => (
          <Select className={cx(small, 'min-w-[200px]')} value={s.productId || ''} onChange={(e) => upd(s.i, 'productId', e.target.value)} data-testid={`pg-product-${s.code}`}>
            <option value="">(empty)</option>
            {cats.map((c) => <optgroup key={c} label={c}>{active.filter((p) => (p.category || 'Other') === c).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>)}
            {s.productId && !active.some((p) => p.id === s.productId) && <option value={s.productId}>{productsById[s.productId]?.name || 'Removed product'}</option>}
          </Select>) },
        { label: 'Price', get: (s) => <Input type="number" step="0.05" className={cx(small, 'w-20')} placeholder={productsById[s.productId]?.price ?? ''} value={s.price ?? ''} onChange={(e) => upd(s.i, 'price', e.target.value)} /> },
        { label: 'Capacity', get: (s) => <Input type="number" className={cx(small, 'w-16')} value={s.capacity} onChange={(e) => upd(s.i, 'capacity', e.target.value)} /> },
        { label: 'Par', get: (s) => <Input type="number" className={cx(small, 'w-16')} value={s.par} onChange={(e) => upd(s.i, 'par', e.target.value)} /> },
        { label: 'Reorder at', get: (s) => <Input type="number" className={cx(small, 'w-16')} value={s.reorder ?? ''} onChange={(e) => upd(s.i, 'reorder', e.target.value)} /> },
        { label: 'In slot now', get: (s) => <Input type="number" className={cx(small, 'w-16')} value={s.count ?? 0} onChange={(e) => upd(s.i, 'count', e.target.value)} /> },
        { label: 'Margin', right: true, get: (s) => { const p = productsById[s.productId]; const pr = slotPrice(s, p); return p && pr ? pct((pr - unitCost(p)) / pr) : ''; } },
        { label: '', get: (s) => <button onClick={() => setSlots((x) => x.filter((_, j) => j !== s.i))} className="text-gray-500 hover:text-red-300 p-1" aria-label={`Remove ${s.code}`}><Trash2 className="w-4 h-4" /></button> },
      ]} />
      <div className="p-4 border-t border-gray-700 flex flex-wrap gap-3 justify-between items-center">
        <div className="flex gap-2 items-center">
          <Button variant="secondary" className={small} onClick={() => setSlots((x) => [...x, { code: '', productId: '', capacity: layout.capacity, par: layout.par, reorder: 3, count: 0, price: '' }])}><Plus className="w-4 h-4" /> Add slot</Button>
          <span className="text-xs text-gray-400">{filled.length} of {slots.length} slots filled · avg margin {pct(avgMargin)}</span>
        </div>
        <div className="flex gap-2 items-center"><ErrorNote>{err}</ErrorNote><Button onClick={save} loading={busy} data-testid="pg-save">Save planogram</Button></div>
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Products & warehouse stock
// ---------------------------------------------------------------------------
function Products({ products, flash }) {
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('all');
  const [editing, setEditing] = useState(null);
  const [buying, setBuying] = useState(false);
  const [busy, setBusy] = useState(false);
  const items = products.items;
  const cats = [...new Set(items.map((p) => p.category || 'Other'))].sort();
  const list = items.filter((p) => (cat === 'all' || (p.category || 'Other') === cat) && `${p.name} ${p.supplier}`.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => (a.category || '').localeCompare(b.category || '') || a.name.localeCompare(b.name));
  const stockValue = items.reduce((t, p) => t + Math.max(0, num(p.stock)) * unitCost(p), 0);

  const seed = async () => {
    setBusy(true);
    try {
      const batch = writeBatch(db);
      STARTER_PRODUCTS.forEach((p) => batch.set(doc(collection(db, 'vendProducts')), { ...p, stock: 0, createdAt: serverTimestamp() }));
      await batch.commit();
      flash(`Loaded ${STARTER_PRODUCTS.length} products`);
    } catch (e) { window.alert(friendlyError(e)); } finally { setBusy(false); }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2 items-center justify-between">
        <div className="flex gap-2 flex-wrap">
          <div className="relative"><Search className="w-4 h-4 absolute left-2.5 top-2.5 text-gray-500" /><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search products" className={cx(small, 'pl-8 w-48')} /></div>
          <Select value={cat} onChange={(e) => setCat(e.target.value)} className={cx(small, '!w-auto')}><option value="all">All categories</option>{cats.map((c) => <option key={c}>{c}</option>)}</Select>
        </div>
        <div className="flex gap-2 flex-wrap">
          <Button variant="secondary" className={small} onClick={() => exportCsv(list, 'products', [
            { label: 'Product', get: (p) => p.name }, { label: 'Category', get: (p) => p.category }, { label: 'Supplier', get: (p) => p.supplier },
            { label: 'Case qty', get: (p) => p.caseQty }, { label: 'Case cost', get: (p) => p.caseCost }, { label: 'Unit cost', get: (p) => unitCost(p).toFixed(3) },
            { label: 'Price', get: (p) => p.price }, { label: 'Taxable', get: (p) => (p.taxable ? 'Yes' : 'No') }, { label: 'Stock', get: (p) => num(p.stock) }, { label: 'Active', get: (p) => (p.active === false ? 'No' : 'Yes') },
          ])}><Download className="w-4 h-4" /> CSV</Button>
          {items.length > 0 && <Button variant="secondary" className={small} onClick={() => setBuying(true)} data-testid="record-purchase"><ShoppingCart className="w-4 h-4" /> Record purchase</Button>}
          <Button className={small} onClick={() => setEditing({})}><Plus className="w-4 h-4" /> Product</Button>
        </div>
      </div>
      {items.length === 0 ? (
        <Card><Empty icon={Package} title="No products yet" text={`Load the ${STARTER_PRODUCTS.length} item starter catalog (Dec 2026 Sam's Club costs and InnoVend prices), then edit as prices change.`}
          action={<Button onClick={seed} loading={busy} data-testid="seed-products">Load starter catalog</Button>} /></Card>
      ) : (
        <Card>
          <div className="p-3 text-xs text-gray-400 border-b border-gray-700">{items.length} products · stock at home worth {money(stockValue)} at cost</div>
          <Table rows={list} onRow={setEditing} cols={[
            { label: 'Product', get: (p) => <span className={p.active === false ? 'text-gray-500 line-through' : ''}>{p.name}{p.note && <span className="block text-xs text-yellow-300/80">{p.note}</span>}</span> },
            { label: 'Category', get: (p) => <span className="text-gray-400">{p.category}</span> },
            { label: 'Supplier', get: (p) => <span className="text-gray-400">{p.supplier}</span> },
            { label: 'Unit cost', right: true, get: (p) => money(unitCost(p)) },
            { label: 'Price', right: true, get: (p) => money(p.price) },
            { label: 'Margin', right: true, get: (p) => (num(p.price) ? pct((num(p.price) - unitCost(p)) / num(p.price)) : '') },
            { label: 'Tax', get: (p) => (p.taxable ? <Badge color="yellow">MD tax</Badge> : '') },
            { label: 'Stock', right: true, get: (p) => <span className={num(p.stock) <= 0 ? 'text-red-300' : ''}>{num(p.stock)}</span> },
          ]} />
        </Card>
      )}
      {editing && <ProductModal p={editing} onClose={() => setEditing(null)} flash={flash} />}
      {buying && <PurchaseModal products={items} onClose={() => setBuying(false)} flash={flash} />}
    </div>
  );
}

function ProductModal({ p, onClose, flash }) {
  const isNew = !p.id;
  const [f, setF] = useState({
    name: p.name || '', category: p.category || 'Snacks', size: p.size || '', supplier: p.supplier || "Sam's Club", caseQty: p.caseQty ?? '', caseCost: p.caseCost ?? '',
    unitCost: p.unitCost ?? '', price: p.price ?? '', taxable: !!p.taxable, upc: p.upc || '', stock: p.stock ?? 0, active: p.active !== false, note: p.note || '',
  });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const uc = unitCost(f);
  const save = async () => {
    if (!f.name.trim() || !(num(f.price) > 0)) { setErr('Name and a vend price are required.'); return; }
    setBusy(true);
    const data = { ...f, name: f.name.trim(), caseQty: num(f.caseQty), caseCost: num(f.caseCost), unitCost: Number(uc.toFixed(3)), price: num(f.price), stock: num(f.stock), updatedAt: serverTimestamp() };
    try {
      if (isNew) await addDoc(collection(db, 'vendProducts'), { ...data, createdAt: serverTimestamp() });
      else await updateDoc(doc(db, 'vendProducts', p.id), data);
      flash('Product saved'); onClose();
    } catch (e) { setErr(friendlyError(e)); setBusy(false); }
  };
  const del = async () => {
    if (!window.confirm(`Delete ${p.name}? Planogram slots using it will show as removed. Marking it inactive is usually better.`)) return;
    await deleteDoc(doc(db, 'vendProducts', p.id)); flash('Product deleted'); onClose();
  };
  const s = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  return (
    <Modal title={isNew ? 'New product' : f.name} onClose={onClose} footer={<>
      {!isNew && <Button variant="ghost" onClick={del}><Trash2 className="w-4 h-4" /> Delete</Button>}
      <Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={save} loading={busy}>Save</Button></>}>
      <div className="grid sm:grid-cols-2 gap-3">
        <Field label="Name" required className="sm:col-span-2"><Input value={f.name} onChange={s('name')} /></Field>
        <Field label="Category"><Input value={f.category} onChange={s('category')} list="vend-cats" /></Field>
        <Field label="Supplier"><Input value={f.supplier} onChange={s('supplier')} /></Field>
        <Field label="Pack / size note" className="sm:col-span-2"><Input value={f.size} onChange={s('size')} /></Field>
        <Field label="Units per case"><Input type="number" value={f.caseQty} onChange={s('caseQty')} /></Field>
        <Field label="Case cost ($)"><Input type="number" step="0.01" value={f.caseCost} onChange={s('caseCost')} /></Field>
        <Field label="Unit cost ($)" hint={num(f.caseQty) && num(f.caseCost) ? 'Worked out from the case' : 'Used when there is no case price'}><Input type="number" step="0.001" value={num(f.caseQty) && num(f.caseCost) ? uc.toFixed(3) : f.unitCost} onChange={s('unitCost')} disabled={!!(num(f.caseQty) && num(f.caseCost))} /></Field>
        <Field label="Vend price ($)" required hint={num(f.price) ? `Margin ${pct((num(f.price) - uc) / num(f.price))}${f.taxable ? `, MD tax ~${money(num(f.price) * MD_VENDING_TAX)}` : ''}` : ''}><Input type="number" step="0.05" value={f.price} onChange={s('price')} /></Field>
        <Field label="Units at home (stock)"><Input type="number" value={f.stock} onChange={s('stock')} /></Field>
        <Field label="UPC"><Input value={f.upc} onChange={s('upc')} /></Field>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.taxable} onChange={s('taxable')} /> MD sales tax applies (candy, soda)</label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.active} onChange={s('active')} /> Active (can go in a planogram)</label>
        <Field label="Note" className="sm:col-span-2"><Input value={f.note} onChange={s('note')} /></Field>
        <div className="sm:col-span-2"><ErrorNote>{err}</ErrorNote></div>
      </div>
    </Modal>
  );
}

function PurchaseModal({ products, onClose, flash }) {
  const [date, setDate] = useState(toInputDate(new Date()));
  const [supplier, setSupplier] = useState("Sam's Club");
  const [lines, setLines] = useState([{ productId: '', cases: 1, caseCost: '' }]);
  const [updateCost, setUpdateCost] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const byId = Object.fromEntries(products.map((p) => [p.id, p]));
  const sorted = [...products].sort((a, b) => a.name.localeCompare(b.name));
  const full = lines.filter((l) => l.productId && num(l.cases) > 0).map((l) => {
    const p = byId[l.productId]; const cc = l.caseCost === '' ? num(p.caseCost) : num(l.caseCost);
    return { productId: l.productId, name: p.name, cases: num(l.cases), units: num(l.cases) * Math.max(1, num(p.caseQty)), caseCost: cc, cost: num(l.cases) * cc };
  });
  const total = full.reduce((t, l) => t + l.cost, 0);
  const upd = (i, k, v) => setLines((x) => x.map((l, j) => (j === i ? { ...l, [k]: v } : l)));
  const save = async () => {
    if (!full.length) { setErr('Add at least one product.'); return; }
    setBusy(true);
    try {
      const batch = writeBatch(db);
      batch.set(doc(collection(db, 'vendPurchases')), { date: Timestamp.fromDate(dateFromInput(date)), supplier, lines: full, total, createdAt: serverTimestamp() });
      full.forEach((l) => batch.update(doc(db, 'vendProducts', l.productId), { stock: increment(l.units), ...(updateCost && l.caseCost ? { caseCost: l.caseCost } : {}) }));
      await batch.commit();
      flash(`Purchase saved: ${money(total)}`); onClose();
    } catch (e) { setErr(friendlyError(e)); setBusy(false); }
  };
  return (
    <Modal wide title="Record a purchase" subtitle="Adds the units to stock at home." onClose={onClose} footer={<><span className="mr-auto text-sm text-gray-300">Total {money(total)}</span><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={save} loading={busy}>Save purchase</Button></>}>
      <div className="grid sm:grid-cols-2 gap-3 mb-4">
        <Field label="Date"><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field label="Store"><Input value={supplier} onChange={(e) => setSupplier(e.target.value)} /></Field>
      </div>
      <div className="space-y-2">
        {lines.map((l, i) => (
          <div key={i} className="flex gap-2 items-center">
            <Select value={l.productId} onChange={(e) => upd(i, 'productId', e.target.value)} className={cx(small, 'flex-1')}><option value="">Product...</option>{sorted.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select>
            <Input type="number" min="1" value={l.cases} onChange={(e) => upd(i, 'cases', e.target.value)} className={cx(small, 'w-16')} aria-label="Cases" />
            <Input type="number" step="0.01" placeholder={byId[l.productId]?.caseCost ?? 'case $'} value={l.caseCost} onChange={(e) => upd(i, 'caseCost', e.target.value)} className={cx(small, 'w-24')} aria-label="Case cost" />
            <button onClick={() => setLines((x) => x.filter((_, j) => j !== i))} className="text-gray-500 hover:text-red-300" aria-label="Remove line"><Trash2 className="w-4 h-4" /></button>
          </div>
        ))}
        <p className="text-xs text-gray-500">Columns: product, cases, price per case (blank = current price).</p>
        <Button variant="secondary" className={small} onClick={() => setLines((x) => [...x, { productId: '', cases: 1, caseCost: '' }])}><Plus className="w-4 h-4" /> Line</Button>
        <label className="flex items-center gap-2 text-sm mt-2"><input type="checkbox" checked={updateCost} onChange={(e) => setUpdateCost(e.target.checked)} /> Update each product's case cost to what I paid</label>
        <ErrorNote>{err}</ErrorNote>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Reports
// ---------------------------------------------------------------------------
function rangeFor(key, custom) {
  const now = new Date();
  const end = now.getTime();
  if (key === '30') return [end - 30 * 86400000, end];
  if (key === 'month') return [new Date(now.getFullYear(), now.getMonth(), 1).getTime(), end];
  if (key === 'last') return [new Date(now.getFullYear(), now.getMonth() - 1, 1).getTime(), new Date(now.getFullYear(), now.getMonth(), 1).getTime() - 1];
  if (key === 'ytd') return [new Date(now.getFullYear(), 0, 1).getTime(), end];
  if (key === 'custom') return [custom.from ? new Date(`${custom.from}T00:00:00`).getTime() : 0, custom.to ? new Date(`${custom.to}T23:59:59`).getTime() : end];
  return [0, end];
}

function Reports({ visits, planogramsById, flash }) {
  const [key, setKey] = useState('30');
  const [custom, setCustom] = useState({ from: '', to: '' });
  const [from, to] = rangeFor(key, custom);
  const r = report(visits, planogramsById, from, to);
  const T = r.totals;
  const del = async (v) => {
    if (!window.confirm(`Delete the ${fmtDate(v.date)} visit for ${v.machineLabel}? Slot counts and stock are not rolled back.`)) return;
    await deleteDoc(doc(db, 'vendVisits', v.id)); flash('Visit deleted');
  };
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-2 items-end">
        <Select value={key} onChange={(e) => setKey(e.target.value)} className={cx(small, '!w-auto')} data-testid="report-range">
          <option value="30">Last 30 days</option><option value="month">This month</option><option value="last">Last month</option><option value="ytd">Year to date</option><option value="all">All time</option><option value="custom">Custom...</option>
        </Select>
        {key === 'custom' && <><Input type="date" className={cx(small, '!w-auto')} value={custom.from} onChange={(e) => setCustom({ ...custom, from: e.target.value })} /><Input type="date" className={cx(small, '!w-auto')} value={custom.to} onChange={(e) => setCustom({ ...custom, to: e.target.value })} /></>}
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3" data-testid="report-totals">
        <Stat label="Sales (from counts)" value={money(T.sales)} sub={`${T.units} items · ${T.visits} visits`} />
        <Stat label="Gross profit" value={money(T.gross)} sub={`${pct(T.margin)} margin · COGS ${money(T.cogs)}`} tone="green" />
        <Stat label="Tax, card fees, commission" value={money(T.tax + T.fees + T.commission)} sub={`MD tax ${money(T.tax)} · fees ${money(T.fees)} · host ${money(T.commission)}`} tone="yellow" />
        <Stat label="Net profit" value={money(T.net)} sub={<>Collected {money(T.cash + T.card)} (cash {money(T.cash)}, card {money(T.card)}) · <Variance v={T.variance} /></>} tone={T.net >= 0 ? 'green' : 'red'} />
      </div>
      <p className="text-xs text-gray-500 flex gap-1"><AlertTriangle className="w-3.5 h-3.5 flex-shrink-0" /> Estimates for planning. MD tax uses 6% on 94.5% of taxable sales; check the real return with Puneet. Net is before gas, machine payments and insurance.</p>
      <ReportTable title="By machine" rows={r.machineRows} file="sales-by-machine" cols={[
        { label: 'Machine', get: (m) => <span className="font-mono">{m.label}</span>, csv: (m) => m.label },
        { label: 'Visits', right: true, get: (m) => m.visits }, { label: 'Items', right: true, get: (m) => m.units },
        { label: 'Sales', right: true, get: (m) => money(m.sales), csv: (m) => m.sales.toFixed(2) },
        { label: 'Gross', right: true, get: (m) => money(m.gross), csv: (m) => m.gross.toFixed(2) },
        { label: 'Margin', right: true, get: (m) => pct(m.margin), csv: (m) => (m.margin * 100).toFixed(1) },
        { label: 'Net', right: true, get: (m) => money(m.net), csv: (m) => m.net.toFixed(2) },
        { label: 'Over / short', right: true, get: (m) => <Variance v={m.variance} />, csv: (m) => m.variance.toFixed(2) },
      ]} />
      <ReportTable title="By product (best sellers first)" rows={r.productRows} file="sales-by-product" cols={[
        { label: 'Product', get: (p) => p.name }, { label: 'Sold', right: true, get: (p) => p.units },
        { label: 'Sales', right: true, get: (p) => money(p.sales), csv: (p) => p.sales.toFixed(2) },
        { label: 'Gross', right: true, get: (p) => money(p.gross), csv: (p) => p.gross.toFixed(2) },
        { label: 'Margin', right: true, get: (p) => pct(p.margin), csv: (p) => (p.margin * 100).toFixed(1) },
      ]} />
      <ReportTable title="By month" rows={r.monthRows} rowKey={(m) => m.month} file="sales-by-month" cols={[
        { label: 'Month', get: (m) => m.month }, { label: 'Items', right: true, get: (m) => m.units },
        { label: 'Sales', right: true, get: (m) => money(m.sales), csv: (m) => m.sales.toFixed(2) },
        { label: 'Gross', right: true, get: (m) => money(m.gross), csv: (m) => m.gross.toFixed(2) },
      ]} />
      <ReportTable title="Visits and collections" rows={[...r.visits].sort((a, b) => toMs(b.date) - toMs(a.date))} file="collections" cols={[
        { label: 'Date', get: (v) => fmtDate(v.date) }, { label: 'Machine', get: (v) => v.machineLabel },
        { label: 'Items', right: true, get: (v) => v.unitsSold }, { label: 'Expected', right: true, get: (v) => money(v.expectedSales), csv: (v) => num(v.expectedSales).toFixed(2) },
        { label: 'Cash', right: true, get: (v) => money(v.cashCollected), csv: (v) => num(v.cashCollected).toFixed(2) },
        { label: 'Card', right: true, get: (v) => money(v.cardSales), csv: (v) => num(v.cardSales).toFixed(2) },
        { label: 'Over / short', right: true, get: (v) => <Variance v={num(v.cashCollected) + num(v.cardSales) - num(v.expectedSales)} />, csv: (v) => (num(v.cashCollected) + num(v.cardSales) - num(v.expectedSales)).toFixed(2) },
        { label: 'Notes', get: (v) => <span className="text-gray-400 text-xs">{v.notes}</span>, csv: (v) => v.notes },
        { label: '', get: (v) => <button onClick={() => del(v)} className="text-gray-500 hover:text-red-300 p-1 print:hidden" aria-label="Delete visit"><Trash2 className="w-4 h-4" /></button>, csv: null },
      ]} />
    </div>
  );
}

function ReportTable({ title, rows, cols, file, rowKey }) {
  const plain = (c, r) => { const v = c.get(r); return typeof v === 'object' ? '' : v; };
  return (
    <Card>
      <div className="p-4 border-b border-gray-700 flex justify-between items-center">
        <p className="font-semibold">{title}</p>
        {rows.length > 0 && <Button variant="ghost" className={small} onClick={() => exportCsv(rows, file, cols.filter((c) => c.csv !== null && c.label).map((c) => ({ label: c.label, get: (r) => (c.csv ? c.csv(r) : plain(c, r)) })))}><Download className="w-4 h-4" /> CSV</Button>}
      </div>
      <Table rows={rows} cols={cols} rowKey={rowKey} empty="No visits in this range." />
    </Card>
  );
}
