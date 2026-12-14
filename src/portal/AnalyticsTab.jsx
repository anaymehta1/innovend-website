// Admin site analytics: any date range (all history is kept), estimated visitor
// locations with service-area cities marked, live viewers and CSV export.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { collection, onSnapshot, query, orderBy, limit, getDocs, where, startAfter, Timestamp } from 'firebase/firestore';
import { RefreshCw, Download, Eye, Users, BarChart3, MapPin, CalendarRange } from 'lucide-react';
import { db } from '../services/firebase';
import { Card, Button, Input, ErrorNote, fmtDate, timeAgo, toDate, friendlyError, exportCsv, cx } from './ui';

// Montgomery County, MD places we serve. Matched against the estimated city.
const SERVICE_CITIES = new Set([
  'Rockville', 'Gaithersburg', 'North Potomac', 'Potomac', 'Germantown', 'Bethesda', 'Silver Spring', 'Olney',
  'Derwood', 'Darnestown', 'Clarksburg', 'Damascus', 'Kensington', 'Wheaton', 'Chevy Chase', 'Takoma Park',
  'Montgomery Village', 'Boyds', 'Poolesville', 'Burtonsville', 'Laytonsville', 'Brookeville', 'Sandy Spring',
  'Ashton', 'Garrett Park', 'Glen Echo', 'Cabin John', 'Aspen Hill', 'Colesville', 'White Oak', 'Hillandale',
  'Travilah', 'Cloverly', 'Fairland', 'Redland', 'Washington Grove', 'Spencerville', 'Barnesville', 'Dickerson',
]);
const inServiceArea = (v) => v.region === 'MD' && SERVICE_CITIES.has(v.city);
const placeOf = (v) => (v.city ? `${v.city}${v.region ? `, ${v.region}` : ''}` : v.region ? `${v.region}${v.country ? `, ${v.country}` : ''}` : v.country || 'Unknown');

const PAGE = 5000; // Firestore refuses a single query limit above 10,000, so load in pages
const MAX_DOCS = 50000; // a safety cap on one load; the page says when it is hit
const dayStart = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const isoDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const parseDay = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };

const PRESETS = [
  { id: 'today', label: 'Today', from: (t) => t },
  { id: '7', label: '7 days', from: (t) => addDays(t, -6) },
  { id: '30', label: '30 days', from: (t) => addDays(t, -29) },
  { id: '90', label: '90 days', from: (t) => addDays(t, -89) },
  { id: 'year', label: 'This year', from: (t) => new Date(t.getFullYear(), 0, 1) },
  { id: 'all', label: 'All time', from: () => null },
];

function countBy(arr, fn) {
  const m = new Map();
  arr.forEach((v) => { const k = fn(v); m.set(k, (m.get(k) || 0) + 1); });
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
}

// Daily bars for short ranges, weekly or monthly for longer ones.
function buckets(views, from, to) {
  const days = Math.round((to - from) / 86400000);
  const unit = days <= 45 ? 'day' : days <= 200 ? 'week' : 'month';
  const keyOf = (d) => {
    if (unit === 'day') return isoDay(d);
    if (unit === 'week') return isoDay(addDays(dayStart(d), -dayStart(d).getDay()));
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  };
  const labelOf = (k) => {
    if (unit === 'month') { const [y, m] = k.split('-').map(Number); return new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'short', year: 'numeric' }); }
    const d = parseDay(k);
    return `${unit === 'week' ? 'Week of ' : ''}${d.toLocaleDateString('en-US', { weekday: unit === 'day' ? 'short' : undefined, month: 'short', day: 'numeric' })}`;
  };
  const map = new Map();
  for (let d = new Date(from); d < to; d = addDays(d, 1)) map.set(keyOf(d), 0);
  views.forEach((v) => { const t = toDate(v.timestamp); if (t) { const k = keyOf(t); if (map.has(k)) map.set(k, map.get(k) + 1); } });
  return { unit, rows: [...map.entries()].map(([k, n]) => ({ key: k, label: labelOf(k), views: n })) };
}

function List({ title, rows, empty, render }) {
  return (
    <Card className="p-4">
      <h3 className="font-bold mb-3">{title}</h3>
      {rows.length === 0 ? <p className="text-sm text-gray-500">{empty}</p> : rows.map(render)}
    </Card>
  );
}

function StatBox({ label, value, icon: Icon }) {
  return (
    <Card className="p-4">
      <div className="flex items-center gap-2 text-sm text-gray-400"><Icon className="w-4 h-4" /> {label}</div>
      <p className="text-2xl font-bold mt-1" data-testid={`an-${label.toLowerCase().replace(/[^a-z]+/g, '-')}`}>{value}</p>
    </Card>
  );
}

export default function AnalyticsTab() {
  const today = dayStart(new Date());
  const [preset, setPreset] = useState('30');
  const [custom, setCustom] = useState({ from: isoDay(addDays(today, -29)), to: isoDay(today) });
  const [views, setViews] = useState([]);
  const [capped, setCapped] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [live, setLive] = useState([]);
  const [areaOnly, setAreaOnly] = useState(false);

  // The range as [from, to): from is null for all time.
  const range = useMemo(() => {
    const t = dayStart(new Date());
    if (preset === 'custom') {
      const f = parseDay(custom.from); const e = parseDay(custom.to);
      return f <= e ? { from: f, to: addDays(e, 1) } : { from: e, to: addDays(f, 1) };
    }
    const p = PRESETS.find((x) => x.id === preset);
    return { from: p.from(t), to: addDays(t, 1) };
  }, [preset, custom.from, custom.to]);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const base = [];
      if (range.from) base.push(where('timestamp', '>=', Timestamp.fromDate(range.from)));
      base.push(where('timestamp', '<', Timestamp.fromDate(range.to)), orderBy('timestamp', 'desc'));
      const docs = [];
      let last = null;
      for (;;) {
        const snap = await getDocs(query(collection(db, 'analytics'), ...base, ...(last ? [startAfter(last)] : []), limit(PAGE)));
        docs.push(...snap.docs);
        if (snap.size < PAGE || docs.length >= MAX_DOCS) break;
        last = snap.docs[snap.docs.length - 1];
      }
      setViews(docs.map((d) => ({ id: d.id, ...d.data() })));
      setCapped(docs.length >= MAX_DOCS);
    } catch (e) { setError(friendlyError(e)); } finally { setLoading(false); }
  }, [range]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const unsub = onSnapshot(query(collection(db, 'liveViewers'), orderBy('lastSeen', 'desc')),
      (s) => setLive(s.docs.map((d) => ({ id: d.id, ...d.data() })).filter((v) => toDate(v.lastSeen) > new Date(Date.now() - 2 * 60 * 1000))),
      () => setLive([]));
    return unsub;
  }, []);

  const stats = useMemo(() => {
    const shown = areaOnly ? views.filter(inServiceArea) : views;
    const located = views.filter((v) => v.city || v.region || v.country);
    const first = views.length ? toDate(views[views.length - 1].timestamp) : null;
    const from = range.from || (first ? dayStart(first) : addDays(range.to, -1));
    return {
      shown,
      total: shown.length,
      unique: new Set(shown.map((v) => v.sessionId)).size,
      area: views.filter(inServiceArea).length,
      located: located.length,
      chart: buckets(shown, from, range.to),
      pages: countBy(shown, (v) => v.section || v.page || 'Home').slice(0, 10),
      referrers: countBy(shown, (v) => v.referrer || 'Direct').slice(0, 8),
      places: countBy(located, placeOf).slice(0, 15),
      recent: shown.slice(0, 25),
    };
  }, [views, areaOnly, range]);

  const rangeLabel = range.from
    ? `${range.from.toLocaleDateString()} to ${addDays(range.to, -1).toLocaleDateString()}`
    : 'All time';
  const max = Math.max(1, ...stats.chart.rows.map((d) => d.views));

  return (
    <div className="space-y-6" data-testid="analytics-tab">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-bold">Site analytics</h2>
        <Button variant="secondary" onClick={load} loading={loading}><RefreshCw className="w-4 h-4" /> Refresh</Button>
      </div>

      <Card className="p-4 space-y-3">
        <div className="flex items-center gap-2 text-sm font-semibold"><CalendarRange className="w-4 h-4" /> Date range</div>
        <div className="flex flex-wrap gap-2">
          {[...PRESETS, { id: 'custom', label: 'Custom' }].map((p) => (
            <button key={p.id} type="button" onClick={() => setPreset(p.id)} data-testid={`range-${p.id}`}
              className={cx('px-3 py-1.5 rounded-lg text-sm border', preset === p.id ? 'bg-blue-600 border-blue-500 text-white' : 'border-gray-700 text-gray-300 hover:bg-slate-800')}>
              {p.label}
            </button>
          ))}
        </div>
        {preset === 'custom' && (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <label htmlFor="an-from">From</label>
            <Input id="an-from" type="date" value={custom.from} max={isoDay(today)} onChange={(e) => e.target.value && setCustom((c) => ({ ...c, from: e.target.value }))} className="w-auto" data-testid="range-from" />
            <label htmlFor="an-to">to</label>
            <Input id="an-to" type="date" value={custom.to} max={isoDay(today)} onChange={(e) => e.target.value && setCustom((c) => ({ ...c, to: e.target.value }))} className="w-auto" data-testid="range-to" />
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-gray-400">
          <span data-testid="range-label">Showing {rangeLabel}</span>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input type="checkbox" checked={areaOnly} onChange={(e) => setAreaOnly(e.target.checked)} data-testid="area-only" />
            Only visitors from our service area
          </label>
        </div>
        {capped && <p className="text-sm text-amber-300">This range has more than {MAX_DOCS.toLocaleString()} views, so only the newest {MAX_DOCS.toLocaleString()} are counted. Pick a shorter range for exact numbers.</p>}
      </Card>

      <ErrorNote>{error}</ErrorNote>

      <Card className="p-4">
        <div className="flex items-center gap-2 mb-3">
          <span className="relative flex h-3 w-3"><span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-green-400 opacity-75" /><span className="relative inline-flex rounded-full h-3 w-3 bg-green-500" /></span>
          <h3 className="font-bold">Live viewers ({live.length})</h3>
        </div>
        {live.length === 0 ? <p className="text-sm text-gray-500">No visitors currently online.</p> : (
          <div className="space-y-1">{live.map((v) => <div key={v.id} className="flex justify-between text-sm bg-slate-800 rounded-lg px-3 py-2"><span>{v.section || v.page}</span><span className="text-gray-500">{timeAgo(v.lastSeen)}</span></div>)}</div>
        )}
      </Card>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatBox label="Page views" value={stats.total.toLocaleString()} icon={Eye} />
        <StatBox label="Unique visitors" value={stats.unique.toLocaleString()} icon={Users} />
        <StatBox label="From service area" value={stats.area.toLocaleString()} icon={MapPin} />
        <StatBox label="With a location" value={stats.located.toLocaleString()} icon={BarChart3} />
      </div>

      <Card className="p-4">
        <h3 className="font-bold mb-3">Views by {stats.chart.unit}</h3>
        <div className="space-y-1.5 max-h-[28rem] overflow-y-auto pr-1">
          {stats.chart.rows.map((d) => (
            <div key={d.key} className="flex items-center gap-3 text-sm">
              <span className="w-36 flex-shrink-0 text-gray-400">{d.label}</span>
              <div className="flex-1 bg-slate-800 rounded h-4"><div className="bg-gradient-to-r from-blue-500 to-cyan-400 h-4 rounded" style={{ width: `${(d.views / max) * 100}%` }} /></div>
              <span className="w-12 text-right">{d.views}</span>
            </div>
          ))}
        </div>
      </Card>

      <div className="grid lg:grid-cols-3 gap-6">
        <List title="Top locations" rows={stats.places} empty="No location data in this range yet. Visits from before this update have none."
          render={([p, n]) => {
            const [city, region] = p.split(', ');
            const ours = region === 'MD' && SERVICE_CITIES.has(city);
            return (
              <div key={p} className="flex justify-between gap-2 text-sm py-1 border-b border-gray-700/50" data-testid="top-location">
                <span className="flex items-center gap-2">{p}{ours && <span className="text-[11px] px-1.5 py-0.5 rounded bg-green-500/15 text-green-300">Service area</span>}</span>
                <span className="text-gray-400">{n}</span>
              </div>
            );
          }} />
        <List title="Top pages" rows={stats.pages} empty="No page data yet"
          render={([p, n]) => <div key={p} className="flex justify-between text-sm py-1 border-b border-gray-700/50"><span>{p}</span><span className="text-gray-400">{n}</span></div>} />
        <List title="Top referrers" rows={stats.referrers} empty="No referrer data yet"
          render={([p, n]) => <div key={p} className="flex justify-between text-sm py-1 border-b border-gray-700/50"><span>{p}</span><span className="text-gray-400">{n}</span></div>} />
      </div>
      <p className="text-xs text-gray-500">Locations are estimated from the visitor&apos;s internet connection and can be off, for example showing a nearby city or the internet provider&apos;s hub. IP addresses are never stored.</p>

      <Card className="p-4">
        <div className="flex justify-between items-center mb-3"><h3 className="font-bold">Recent page views</h3>
          <Button variant="ghost" onClick={() => exportCsv(stats.shown, 'analytics', [
            { label: 'Time', get: (v) => fmtDate(v.timestamp, true) }, { label: 'Page', get: (v) => v.page },
            { label: 'Section', get: (v) => v.section }, { label: 'Referrer', get: (v) => v.referrer },
            { label: 'City', get: (v) => v.city || '' }, { label: 'State', get: (v) => v.region || '' }, { label: 'Country', get: (v) => v.country || '' },
            { label: 'Service area', get: (v) => (inServiceArea(v) ? 'Yes' : 'No') },
          ])}><Download className="w-4 h-4" /> CSV (whole range)</Button>
        </div>
        {stats.recent.length === 0 && <p className="text-sm text-gray-500">No views in this range.</p>}
        {stats.recent.map((v) => (
          <div key={v.id} className="flex justify-between gap-3 text-sm py-1.5 border-b border-gray-700/50">
            <span className="truncate">{v.section || v.page}</span>
            <span className="text-gray-500 whitespace-nowrap">{(v.city || v.region) ? `${placeOf(v)} · ` : ''}{v.referrer} · {timeAgo(v.timestamp)}</span>
          </div>
        ))}
      </Card>
    </div>
  );
}
