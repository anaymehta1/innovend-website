// InnoVend admin portal.
// Rebuilt Dec 2026: each data source loads on its own (one failure no longer blanks
// every tab), lives at module level (no remounts while typing), works on a phone,
// and adds client onboarding, a client request inbox and notification settings.
import React, { useEffect, useMemo, useState, useCallback } from 'react';
import {
  collection, doc, onSnapshot, query, orderBy, limit, getDocs, updateDoc, deleteDoc, setDoc, addDoc,
  serverTimestamp, Timestamp, deleteField,
} from 'firebase/firestore';
import { ref as storageRef, uploadBytes, getDownloadURL } from 'firebase/storage';
import { httpsCallable } from 'firebase/functions';
import {
  Users, Building2, Zap, FileText, Inbox, BarChart3, Shield, Settings, UserPlus, Search, RefreshCw, Download,
  Edit, Trash2, Mail, Send, Ban, CheckCircle2, AlertTriangle, Eye, Copy, LayoutDashboard, Plus, Clock, Activity,
  ExternalLink, KeyRound, LogOut, Upload, MessageSquare, X,
} from 'lucide-react';
import { db, storage, functions } from '../services/firebase';
import { useAuth } from '../contexts/AuthContext';
import OnboardWizard, { InviteResult } from './OnboardWizard';
import { AdminDocuments } from './Documents';
import {
  Modal, Field, Input, Select, Textarea, Button, Badge, StatusBadge, Card, Empty, ErrorNote, SuccessNote,
  fmtDate, timeAgo, toDate, toInputDate, fmtPhone, friendlyError, exportCsv, copyText, cx,
  MACHINE_TYPES, MACHINE_STATUSES, FACILITY_LOCATIONS, BUSINESS_TYPES, MACHINE_ID_RE, nextMachineId, machineLabel,
} from './ui';

const call = (name) => httpsCallable(functions, name);

const TABS = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'onboarding', label: 'Onboarding', icon: UserPlus },
  { id: 'clients', label: 'Clients', icon: Users },
  { id: 'businesses', label: 'Businesses', icon: Building2 },
  { id: 'machines', label: 'Machines', icon: Zap },
  { id: 'leads', label: 'Service Requests', icon: FileText },
  { id: 'inbox', label: 'Inbox', icon: Inbox },
  { id: 'analytics', label: 'Analytics', icon: BarChart3 },
  { id: 'security', label: 'Security', icon: Shield },
  { id: 'settings', label: 'Settings', icon: Settings },
];

// ---------------------------------------------------------------------------
// Data hook: live listeners, one per collection, each with its own error.
// ---------------------------------------------------------------------------
function useCollection(name, opts = {}) {
  const [state, setState] = useState({ items: [], loading: true, error: '' });
  const { order, max } = opts;
  useEffect(() => {
    let q = collection(db, name);
    if (order) q = query(q, orderBy(order, 'desc'), limit(max || 200));
    const unsub = onSnapshot(
      q,
      (snap) => setState({ items: snap.docs.map((d) => ({ id: d.id, ...d.data() })), loading: false, error: '' }),
      (err) => {
        console.error(`Admin: failed to load ${name}`, err);
        // Fall back to unordered read if an index or ordering field is missing.
        if (order) {
          getDocs(collection(db, name))
            .then((s) => setState({ items: s.docs.map((d) => ({ id: d.id, ...d.data() })), loading: false, error: '' }))
            .catch((e2) => setState({ items: [], loading: false, error: friendlyError(e2) }));
        } else {
          setState({ items: [], loading: false, error: friendlyError(err) });
        }
      },
    );
    return unsub;
  }, [name, order, max]);
  return state;
}

const byDateDesc = (field) => (a, b) => (toDate(b[field])?.getTime() || 0) - (toDate(a[field])?.getTime() || 0);
const fullName = (u) => `${u?.firstName || ''} ${u?.lastName || ''}`.trim() || u?.email || 'Unnamed';

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------
export default function AdminPortal({ onExit }) {
  const { user, userProfile, signOut } = useAuth();
  const [tab, setTab] = useState(() => sessionStorage.getItem('adminTab') || 'overview');
  const [search, setSearch] = useState('');
  const [wizard, setWizard] = useState(null); // null | prefill object
  const [editing, setEditing] = useState(null); // { type, item }
  const [toast, setToast] = useState('');

  const users = useCollection('users');
  const businesses = useCollection('businesses');
  const machines = useCollection('machines');
  const invites = useCollection('onboardingInvites');
  const leads = useCollection('serviceRequests', { order: 'submittedAt', max: 300 });
  const clientRequests = useCollection('clientRequests', { order: 'createdAt', max: 300 });
  // Unordered: older feedback only has "timestamp", and orderBy would silently hide those.
  const feedback = useCollection('feedback');
  const notes = useCollection('adminNotes');

  useEffect(() => { sessionStorage.setItem('adminTab', tab); }, [tab]);

  const flash = useCallback((msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 3500);
  }, []);

  // Auto sign out after 30 minutes of inactivity, and when the tab is closed.
  useEffect(() => {
    let timer;
    const reset = () => {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        await signOut();
        onExit && onExit();
        alert('You were signed out after 30 minutes of inactivity. Please sign in again.');
      }, 30 * 60 * 1000);
    };
    const events = ['mousedown', 'keydown', 'scroll', 'touchstart'];
    events.forEach((e) => window.addEventListener(e, reset, { passive: true }));
    const onUnload = () => { signOut(); };
    window.addEventListener('beforeunload', onUnload);
    reset();
    return () => {
      clearTimeout(timer);
      events.forEach((e) => window.removeEventListener(e, reset));
      window.removeEventListener('beforeunload', onUnload);
    };
  }, [signOut, onExit]);

  const noteFor = (type, id, legacy) => {
    const n = notes.items.find((x) => x.id === `${type}_${id}`);
    return n ? n.text || '' : legacy || '';
  };
  const saveNote = async (type, id, text, legacyCollection) => {
    await setDoc(doc(db, 'adminNotes', `${type}_${id}`), { text, type, refId: id, updatedAt: serverTimestamp(), updatedBy: user?.uid || null });
    if (legacyCollection) {
      // move old notes out of the client-readable document
      try { await updateDoc(doc(db, legacyCollection, id), { notes: deleteField() }); } catch { /* field may not exist */ }
    }
  };

  const ctx = {
    users, businesses, machines, invites, leads, clientRequests, feedback,
    noteFor, saveNote, flash, setEditing, setWizard, setTab, me: user,
  };

  const counts = {
    onboarding: invites.items.filter((i) => ['sent', 'opened', 'verified', 'locked'].includes(i.status)).length,
    leads: leads.items.filter((r) => !r.status || r.status === 'pending' || r.status === 'new').length,
    inbox: clientRequests.items.filter((r) => r.status === 'new').length + feedback.items.filter((r) => !r.status || r.status === 'new').length,
  };

  const searchResults = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return [];
    const out = [];
    users.items.forEach((u) => {
      if (`${fullName(u)} ${u.email} ${u.phone} ${u.businessName}`.toLowerCase().includes(q)) out.push({ type: 'user', item: u, title: fullName(u), sub: `${u.email || ''} · ${u.role || 'client'}` });
    });
    businesses.items.forEach((b) => {
      if (`${b.businessName} ${b.primaryLocation?.city} ${b.primaryContact?.name}`.toLowerCase().includes(q)) out.push({ type: 'business', item: b, title: b.businessName, sub: b.primaryLocation?.city || 'Business' });
    });
    machines.items.forEach((m) => {
      if (`${m.machineId} ${m.facilityLocation} ${m.location?.address} ${m.location?.city}`.toLowerCase().includes(q)) out.push({ type: 'machine', item: m, title: machineLabel(m), sub: m.facilityLocation || m.location?.address || 'Machine' });
    });
    leads.items.forEach((r) => {
      if (`${r.businessName} ${r.firstName} ${r.lastName} ${r.email}`.toLowerCase().includes(q)) out.push({ type: 'lead', item: r, title: r.businessName || r.email, sub: 'Service request' });
    });
    return out.slice(0, 12);
  }, [search, users.items, businesses.items, machines.items, leads.items]);

  return (
    <div className="min-h-screen pt-20 sm:pt-24 pb-24 px-3 sm:px-6 lg:px-8" data-testid="admin-portal">
      <div className="max-w-7xl mx-auto">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold">Admin Portal</h1>
            <p className="text-sm text-gray-400">Signed in as {userProfile?.email || user?.email}</p>
          </div>
          <div className="flex gap-2">
            <Button onClick={() => setWizard({})} className="flex-1 sm:flex-none" data-testid="onboard-button"><UserPlus className="w-4 h-4" /> Onboard</Button>
            <Button variant="secondary" onClick={async () => { await signOut(); onExit && onExit(); }} title="Sign out"><LogOut className="w-4 h-4" /></Button>
          </div>
        </div>

        {/* Search */}
        <div className="relative mb-4">
          <Search className="w-4 h-4 absolute left-3 top-3.5 text-gray-500" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search clients, businesses, machines, requests..." className="pl-9" />
          {search && (
            <div className="absolute z-30 mt-1 w-full bg-slate-900 border border-gray-700 rounded-lg shadow-xl max-h-80 overflow-y-auto">
              {searchResults.length === 0 && <p className="p-3 text-sm text-gray-500">No matches</p>}
              {searchResults.map((r) => (
                <button key={`${r.type}-${r.item.id}`} className="w-full text-left px-3 py-2 hover:bg-slate-800 flex justify-between gap-2"
                  onClick={() => { setSearch(''); setEditing({ type: r.type, item: r.item }); }}>
                  <span><span className="font-semibold">{r.title}</span><span className="block text-xs text-gray-500">{r.sub}</span></span>
                  <Badge>{r.type}</Badge>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Tabs: dropdown on phones, scrollable bar on larger screens */}
        <div className="sm:hidden mb-4">
          <Select value={tab} onChange={(e) => setTab(e.target.value)} aria-label="Section">
            {TABS.map((t) => <option key={t.id} value={t.id}>{t.label}{counts[t.id] ? ` (${counts[t.id]})` : ''}</option>)}
          </Select>
        </div>
        <div className="hidden sm:flex gap-1 mb-6 border-b border-gray-700 overflow-x-auto">
          {TABS.map((t) => (
            <button key={t.id} onClick={() => setTab(t.id)} data-testid={`tab-${t.id}`}
              className={cx('px-3 py-3 text-sm font-semibold transition whitespace-nowrap flex items-center gap-1.5 border-b-2 -mb-px',
                tab === t.id ? 'border-blue-400 text-blue-300' : 'border-transparent text-gray-400 hover:text-white')}>
              <t.icon className="w-4 h-4" /> {t.label}
              {counts[t.id] ? <span className="bg-blue-500 text-white text-xs rounded-full px-1.5 py-0.5">{counts[t.id]}</span> : null}
            </button>
          ))}
        </div>

        {tab === 'overview' && <OverviewTab {...ctx} />}
        {tab === 'onboarding' && <OnboardingTab {...ctx} />}
        {tab === 'clients' && <ClientsTab {...ctx} />}
        {tab === 'businesses' && <BusinessesTab {...ctx} />}
        {tab === 'machines' && <MachinesTab {...ctx} />}
        {tab === 'leads' && <LeadsTab {...ctx} />}
        {tab === 'inbox' && <InboxTab {...ctx} />}
        {tab === 'analytics' && <AnalyticsTab />}
        {tab === 'security' && <SecurityTab />}
        {tab === 'settings' && <SettingsTab {...ctx} />}
      </div>

      {wizard && (
        <OnboardWizard
          businesses={businesses.items}
          prefill={wizard}
          onClose={() => setWizard(null)}
          onCreated={() => flash('Invite created')}
        />
      )}

      {editing?.type === 'user' && <UserModal {...ctx} item={editing.item} onClose={() => setEditing(null)} />}
      {editing?.type === 'business' && <BusinessModal {...ctx} item={editing.item} onClose={() => setEditing(null)} />}
      {editing?.type === 'machine' && <MachineModal {...ctx} item={editing.item} onClose={() => setEditing(null)} />}
      {editing?.type === 'lead' && <LeadModal {...ctx} item={editing.item} onClose={() => setEditing(null)} />}
      {editing?.type === 'clientRequest' && <ClientRequestModal {...ctx} item={editing.item} onClose={() => setEditing(null)} />}
      {editing?.type === 'feedback' && <FeedbackModal {...ctx} item={editing.item} onClose={() => setEditing(null)} />}

      {toast && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[70] bg-green-600 text-white px-5 py-3 rounded-xl shadow-xl flex items-center gap-2" role="status">
          <CheckCircle2 className="w-5 h-5" /> {toast}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Shared bits
// ---------------------------------------------------------------------------
function SectionHeader({ title, count, children }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
      <h2 className="text-xl font-bold">{title}{count !== undefined && <span className="text-gray-500 font-normal"> ({count})</span>}</h2>
      <div className="flex flex-wrap gap-2">{children}</div>
    </div>
  );
}

function LoadState({ source, children }) {
  if (source.loading) return <Card className="p-8 text-center text-gray-400"><RefreshCw className="w-5 h-5 animate-spin inline mr-2" />Loading...</Card>;
  if (source.error) return <ErrorNote>Could not load this list: {source.error}</ErrorNote>;
  return children;
}

function Row({ onClick, children, className }) {
  return (
    <button type="button" onClick={onClick} className={cx('w-full text-left p-4 hover:bg-slate-800/80 transition flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4 border-b border-gray-700/60 last:border-0', className)}>
      {children}
    </button>
  );
}

function Filter({ value, onChange, options }) {
  return (
    <Select value={value} onChange={(e) => onChange(e.target.value)} className="!w-auto !py-2 text-sm">
      {options.map((o) => <option key={o} value={o}>{o === 'all' ? 'All statuses' : o.replace(/-/g, ' ')}</option>)}
    </Select>
  );
}

function Stat({ label, value, icon: Icon, color = 'blue', onClick }) {
  const colors = { blue: 'from-blue-500/20 to-cyan-500/10 border-blue-400/30 text-blue-300', green: 'from-green-500/20 to-cyan-500/10 border-green-400/30 text-green-300', yellow: 'from-yellow-500/20 to-orange-500/10 border-yellow-400/30 text-yellow-300', purple: 'from-purple-500/20 to-blue-500/10 border-purple-400/30 text-purple-300' };
  return (
    <button type="button" onClick={onClick} className={cx('text-left bg-gradient-to-br p-4 rounded-xl border', colors[color])}>
      <div className="flex justify-between items-center mb-1"><span className="text-xs text-gray-400">{label}</span>{Icon && <Icon className="w-4 h-4" />}</div>
      <p className="text-2xl font-bold text-white">{value}</p>
    </button>
  );
}

function NotesField({ value, onChange }) {
  return (
    <Field label="Internal notes" hint="Only admins can see these.">
      <Textarea value={value} onChange={(e) => onChange(e.target.value)} rows={3} />
    </Field>
  );
}

function ConfirmButton({ label = 'Delete', confirmLabel = 'Tap again to confirm', onConfirm, variant = 'danger', icon: Icon = Trash2 }) {
  const [armed, setArmed] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (!armed) return undefined; const t = setTimeout(() => setArmed(false), 4000); return () => clearTimeout(t); }, [armed]);
  return (
    <Button variant={armed ? 'danger' : (variant === 'danger' ? 'ghost' : variant)} loading={busy} onClick={async () => {
      if (!armed) { setArmed(true); return; }
      setBusy(true);
      try { await onConfirm(); } catch (e) { window.alert(friendlyError(e)); } finally { setBusy(false); setArmed(false); }
    }}>
      <Icon className="w-4 h-4" /> {armed ? confirmLabel : label}
    </Button>
  );
}

// ---------------------------------------------------------------------------
// Overview
// ---------------------------------------------------------------------------
function OverviewTab({ users, businesses, machines, invites, leads, clientRequests, feedback, setTab, setEditing, setWizard }) {
  const clients = users.items.filter((u) => u.role !== 'admin');
  const [activity, setActivity] = useState({ items: [], error: '' });
  useEffect(() => {
    const unsub = onSnapshot(query(collection(db, 'adminActivity'), orderBy('createdAt', 'desc'), limit(15)),
      (s) => setActivity({ items: s.docs.map((d) => ({ id: d.id, ...d.data() })), error: '' }),
      (e) => setActivity({ items: [], error: friendlyError(e) }));
    return unsub;
  }, []);

  const newLeads = leads.items.filter((r) => !r.status || r.status === 'pending' || r.status === 'new');
  const openRequests = clientRequests.items.filter((r) => r.status !== 'resolved' && r.status !== 'closed');
  const pendingInvites = invites.items.filter((i) => ['sent', 'opened', 'verified', 'locked'].includes(i.status));
  const loadErrors = [['Clients', users], ['Businesses', businesses], ['Machines', machines], ['Onboarding', invites], ['Service requests', leads], ['Client requests', clientRequests], ['Feedback', feedback]].filter(([, s]) => s.error);

  return (
    <div className="space-y-6">
      {loadErrors.length > 0 && (
        <ErrorNote>Some data could not load: {loadErrors.map(([n, s]) => `${n} (${s.error})`).join('; ')}. The rest of the portal still works.</ErrorNote>
      )}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Stat label="Active clients" value={clients.filter((u) => u.status !== 'disabled').length} icon={Users} onClick={() => setTab('clients')} />
        <Stat label="Machines active" value={`${machines.items.filter((m) => m.status === 'active').length} / ${machines.items.length}`} icon={Zap} color="green" onClick={() => setTab('machines')} />
        <Stat label="New service requests" value={newLeads.length} icon={FileText} color="yellow" onClick={() => setTab('leads')} />
        <Stat label="Invites waiting" value={pendingInvites.length} icon={UserPlus} color="purple" onClick={() => setTab('onboarding')} />
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        <Card>
          <div className="p-4 border-b border-gray-700 flex justify-between items-center">
            <h3 className="font-bold">Needs attention</h3>
          </div>
          {newLeads.length + openRequests.length + pendingInvites.length === 0 && <Empty icon={CheckCircle2} title="All caught up" text="No open requests or pending invites." />}
          {openRequests.slice(0, 5).map((r) => (
            <Row key={r.id} onClick={() => setEditing({ type: 'clientRequest', item: r })}>
              <MessageSquare className="w-4 h-4 text-cyan-300 hidden sm:block" />
              <div className="flex-1"><p className="font-semibold">{r.subject || r.type}</p><p className="text-xs text-gray-500">{r.businessName} · {timeAgo(r.createdAt)}</p></div>
              <div className="flex gap-2">{r.urgency === 'urgent' && <Badge color="red">urgent</Badge>}<StatusBadge status={r.status} /></div>
            </Row>
          ))}
          {newLeads.slice(0, 5).map((r) => (
            <Row key={r.id} onClick={() => setEditing({ type: 'lead', item: r })}>
              <FileText className="w-4 h-4 text-yellow-300 hidden sm:block" />
              <div className="flex-1"><p className="font-semibold">{r.businessName || r.email}</p><p className="text-xs text-gray-500">Service request · {timeAgo(r.submittedAt)}</p></div>
              <StatusBadge status={r.status || 'pending'} />
            </Row>
          ))}
          {pendingInvites.slice(0, 5).map((i) => (
            <Row key={i.id} onClick={() => setTab('onboarding')}>
              <UserPlus className="w-4 h-4 text-purple-300 hidden sm:block" />
              <div className="flex-1"><p className="font-semibold">{i.firstName} {i.lastName}</p><p className="text-xs text-gray-500">{i.kind === 'admin' ? 'Admin invite' : i.businessName} · invited {timeAgo(i.createdAt)}</p></div>
              <StatusBadge status={i.status} />
            </Row>
          ))}
        </Card>

        <Card>
          <div className="p-4 border-b border-gray-700"><h3 className="font-bold">Recent activity</h3></div>
          {activity.error && <div className="p-4"><ErrorNote>{activity.error}</ErrorNote></div>}
          {!activity.error && activity.items.length === 0 && <Empty icon={Activity} title="No activity yet" text="Invites, sign ups and form submissions show up here." />}
          {activity.items.map((a) => (
            <div key={a.id} className="px-4 py-3 border-b border-gray-700/60 last:border-0 text-sm flex justify-between gap-3">
              <span>{a.summary}</span><span className="text-gray-500 whitespace-nowrap">{timeAgo(a.createdAt)}</span>
            </div>
          ))}
        </Card>
      </div>

      <Card className="p-4">
        <h3 className="font-bold mb-2">Quick start: add anyone in 4 steps</h3>
        <ol className="text-sm text-gray-300 list-decimal pl-5 space-y-1">
          <li>Tap <b>Onboard</b> and pick who: a new client business, another person at a client, or an admin.</li>
          <li>Enter their name, email and mobile number (and the business and machine for clients).</li>
          <li>Create the invite, then tap <b>Text the link</b> to send their one time link.</li>
          <li>They tap Start, enter the code we email them on that same page, and set a password. You get an email when they finish.</li>
        </ol>
        <Button className="mt-3" onClick={() => setWizard({})}><UserPlus className="w-4 h-4" /> Onboard</Button>
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Onboarding
// ---------------------------------------------------------------------------
function OnboardingTab({ invites, setWizard, flash }) {
  const [filter, setFilter] = useState('open');
  const [busy, setBusy] = useState('');
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const list = invites.items
    .map((i) => ({ ...i, status: i.status !== 'completed' && i.status !== 'revoked' && toDate(i.expiresAt) < new Date() ? 'expired' : i.status }))
    .filter((i) => filter === 'all' || (filter === 'open' ? ['sent', 'opened', 'verified', 'locked', 'expired', 'completing'].includes(i.status) : i.status === filter))
    .sort(byDateDesc('createdAt'));

  const resend = async (inv) => {
    setBusy(inv.id); setError('');
    try {
      const res = await call('resendOnboardingInvite')({ inviteId: inv.id });
      setResult({ ...res.data, contact: inv });
    } catch (e) { setError(friendlyError(e)); } finally { setBusy(''); }
  };
  const revoke = async (inv) => {
    setBusy(inv.id); setError('');
    try { await call('revokeOnboardingInvite')({ inviteId: inv.id }); flash('Invite cancelled'); } catch (e) { setError(friendlyError(e)); } finally { setBusy(''); }
  };

  const steps = (s) => {
    const order = ['sent', 'opened', 'verified', 'completed'];
    const idx = order.indexOf(s === 'completing' ? 'verified' : s);
    return (
      <div className="flex items-center gap-1 text-[11px] text-gray-500">
        {['Sent', 'Opened', 'Code OK', 'Done'].map((l, i) => (
          <span key={l} className={cx('px-1.5 py-0.5 rounded', idx >= i ? 'bg-blue-500/20 text-blue-200' : 'bg-slate-800')}>{l}</span>
        ))}
      </div>
    );
  };

  return (
    <div>
      <SectionHeader title="Onboarding" count={list.length}>
        <Select value={filter} onChange={(e) => setFilter(e.target.value)} className="!w-auto !py-2 text-sm">
          <option value="open">Open invites</option>
          <option value="completed">Completed</option>
          <option value="revoked">Cancelled</option>
          <option value="all">All</option>
        </Select>
        <Button onClick={() => setWizard({})}><UserPlus className="w-4 h-4" /> Onboard</Button>
        <Button variant="secondary" onClick={() => setWizard({ kind: 'admin' })} data-testid="add-admin"><Shield className="w-4 h-4" /> Add admin</Button>
      </SectionHeader>
      <ErrorNote>{error}</ErrorNote>
      <LoadState source={invites}>
        <Card>
          {list.length === 0 && <Empty icon={UserPlus} title={filter === 'open' ? 'No open invites' : 'Nothing here'} text="Tap Onboard to invite a client, another person at a client, or an admin." />}
          {list.map((inv) => (
            <div key={inv.id} className="p-4 border-b border-gray-700/60 last:border-0">
              <div className="flex flex-col sm:flex-row sm:items-center gap-2 justify-between">
                <div>
                  <p className="font-semibold">{inv.firstName} {inv.lastName} <span className="text-gray-500 font-normal">· {inv.kind === 'admin' ? 'Admin' : inv.businessName}</span></p>
                  <p className="text-xs text-gray-500">{inv.email} · {fmtPhone(inv.phone)} · sent {timeAgo(inv.createdAt)}{inv.sentCount > 1 ? ` (${inv.sentCount}x)` : ''} · expires {fmtDate(inv.expiresAt)}</p>
                  {inv.emailStatus === 'failed' && <p className="text-xs text-red-300 mt-1">Email failed to send. Press Resend, or copy the link after resending.</p>}
                  {inv.status === 'opened' && <p className="text-xs text-yellow-300 mt-1">They opened the link but have not entered the code. If they left the page, press Resend to give them a new link.</p>}
                  <div className="mt-2">{steps(inv.status)}</div>
                </div>
                <div className="flex flex-wrap gap-2 items-center">
                  <StatusBadge status={inv.status} />
                  {inv.status !== 'completed' && inv.status !== 'revoked' && (
                    <>
                      <Button variant="secondary" loading={busy === inv.id} onClick={() => resend(inv)}><Send className="w-4 h-4" /> Resend</Button>
                      <ConfirmButton label="Cancel" icon={Ban} onConfirm={() => revoke(inv)} />
                    </>
                  )}
                  {inv.status === 'revoked' && <Button variant="secondary" onClick={() => setWizard({ kind: inv.kind, firstName: inv.firstName, lastName: inv.lastName, email: inv.email, phone: inv.phone, businessId: inv.businessId || '' })}>Invite again</Button>}
                </div>
              </div>
            </div>
          ))}
        </Card>
      </LoadState>
      {result && (
        <Modal title="New one time link issued" onClose={() => setResult(null)}>
          <InviteResult result={result} contact={result.contact} onClose={() => setResult(null)} />
        </Modal>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Clients (users)
// ---------------------------------------------------------------------------
function ClientsTab({ users, businesses, setEditing, setWizard }) {
  const [filter, setFilter] = useState('all');
  const bizName = (id) => businesses.items.find((b) => b.id === id)?.businessName;
  const list = users.items
    .filter((u) => filter === 'all' || (filter === 'admins' ? u.role === 'admin' : filter === 'unlinked' ? u.role !== 'admin' && !u.businessId : filter === 'disabled' ? u.status === 'disabled' : u.role !== 'admin'))
    .sort(byDateDesc('createdAt'));
  return (
    <div>
      <SectionHeader title="Clients and users" count={list.length}>
        <Select value={filter} onChange={(e) => setFilter(e.target.value)} className="!w-auto !py-2 text-sm">
          <option value="all">Everyone</option>
          <option value="clients">Clients only</option>
          <option value="unlinked">Not linked to a business</option>
          <option value="disabled">Disabled</option>
          <option value="admins">Admins</option>
        </Select>
        <Button variant="secondary" onClick={() => exportCsv(list, 'users', [
          { label: 'First name', get: (u) => u.firstName }, { label: 'Last name', get: (u) => u.lastName }, { label: 'Email', get: (u) => u.email },
          { label: 'Phone', get: (u) => u.phone }, { label: 'Business', get: (u) => bizName(u.businessId) || u.businessName }, { label: 'Role', get: (u) => u.role },
          { label: 'Status', get: (u) => u.status || 'active' }, { label: 'Created', get: (u) => fmtDate(u.createdAt) },
        ])}><Download className="w-4 h-4" /> CSV</Button>
        <Button onClick={() => setWizard({})}><UserPlus className="w-4 h-4" /> Onboard</Button>
      </SectionHeader>
      <LoadState source={users}>
        <Card>
          {list.length === 0 && <Empty icon={Users} title="No users yet" />}
          {list.map((u) => (
            <Row key={u.id} onClick={() => setEditing({ type: 'user', item: u })}>
              <div className="flex-1 min-w-0">
                <p className="font-semibold truncate">{fullName(u)}</p>
                <p className="text-xs text-gray-500 truncate">{u.email} · {fmtPhone(u.phone)}</p>
              </div>
              <div className="sm:w-56 text-sm text-gray-300 truncate">{bizName(u.businessId) || u.businessName || <span className="text-yellow-300">Not linked</span>}</div>
              <div className="flex gap-2">
                {u.role === 'admin' && <Badge color="purple">admin</Badge>}
                <StatusBadge status={u.status || 'active'} />
              </div>
              <Edit className="w-4 h-4 text-gray-500 hidden sm:block" />
            </Row>
          ))}
        </Card>
      </LoadState>
    </div>
  );
}

function UserModal({ item, onClose, businesses, machines, users, noteFor, saveNote, flash, me }) {
  const live = users.items.find((u) => u.id === item.id) || item;
  const [f, setF] = useState({
    firstName: live.firstName || '', lastName: live.lastName || '', email: live.email || '', phone: live.phone || '',
    title: live.title || '', businessId: live.businessId || '', notes: noteFor('user', live.id, live.notes),
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const isSelf = me?.uid === live.id;
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const bizMachines = machines.items.filter((m) => m.businessId && m.businessId === f.businessId);

  const save = async () => {
    setSaving(true); setError('');
    try {
      const biz = businesses.items.find((b) => b.id === f.businessId);
      if (f.email.trim().toLowerCase() !== (live.email || '').toLowerCase()) {
        await call('updateUserProfile')({ userId: live.id, email: f.email.trim().toLowerCase() });
      }
      await updateDoc(doc(db, 'users', live.id), {
        firstName: f.firstName.trim(), lastName: f.lastName.trim(), phone: f.phone.replace(/\D/g, ''), title: f.title.trim(),
        businessId: f.businessId || null, businessName: biz?.businessName || live.businessName || '',
        machineId: bizMachines[0]?.machineId || live.machineId || null,
        updatedAt: serverTimestamp(),
      });
      // keep the business' user list in sync
      if (f.businessId && f.businessId !== live.businessId) {
        const b = businesses.items.find((x) => x.id === f.businessId);
        await updateDoc(doc(db, 'businesses', f.businessId), { users: Array.from(new Set([...(b?.users || []), live.id])), updatedAt: serverTimestamp() });
      }
      if (live.businessId && f.businessId !== live.businessId) {
        const old = businesses.items.find((x) => x.id === live.businessId);
        if (old) await updateDoc(doc(db, 'businesses', live.businessId), { users: (old.users || []).filter((x) => x !== live.id), updatedAt: serverTimestamp() });
      }
      if (f.notes !== noteFor('user', live.id, live.notes)) await saveNote('user', live.id, f.notes, live.notes !== undefined ? 'users' : null);
      flash('Saved');
      onClose();
    } catch (e) { setError(friendlyError(e)); } finally { setSaving(false); }
  };

  const toggleAccess = async () => {
    setError(''); setInfo('');
    try {
      await call('setClientAccess')({ uid: live.id, disabled: live.status !== 'disabled' });
      setInfo(live.status === 'disabled' ? 'Access restored.' : 'Portal access disabled and signed out everywhere.');
    } catch (e) { setError(friendlyError(e)); }
  };
  const sendReset = async () => {
    setError(''); setInfo('');
    try { await call('sendClientPasswordSetup')({ uid: live.id }); setInfo(`Password reset email sent to ${live.email}.`); } catch (e) { setError(friendlyError(e)); }
  };

  return (
    <Modal title={fullName(live)} subtitle={`${live.role === 'admin' ? 'Admin' : 'Client'} · joined ${fmtDate(live.createdAt) || 'unknown'}`} onClose={onClose}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={save} loading={saving}>Save changes</Button></>}>
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="First name"><Input value={f.firstName} onChange={set('firstName')} /></Field>
          <Field label="Last name"><Input value={f.lastName} onChange={set('lastName')} /></Field>
        </div>
        <Field label="Email (sign in)" hint="Changing this also changes their login email."><Input type="email" value={f.email} onChange={set('email')} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Phone"><Input inputMode="numeric" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value.replace(/\D/g, '').slice(0, 10) })} /></Field>
          <Field label="Title"><Input value={f.title} onChange={set('title')} /></Field>
        </div>
        {live.role !== 'admin' && (
          <Field label="Business" hint={bizMachines.length ? `Sees ${bizMachines.length} machine(s): ${bizMachines.map(machineLabel).join(', ')}` : 'Their portal shows this business and its machines.'}>
            <Select value={f.businessId} onChange={set('businessId')}>
              <option value="">Not linked</option>
              {businesses.items.map((b) => <option key={b.id} value={b.id}>{b.businessName}</option>)}
            </Select>
          </Field>
        )}
        <NotesField value={f.notes} onChange={(v) => setF({ ...f, notes: v })} />
        {live.role !== 'admin' && !isSelf && (
          <div className="flex flex-wrap gap-2 pt-2 border-t border-gray-700">
            <Button variant="secondary" onClick={sendReset}><KeyRound className="w-4 h-4" /> Send password reset</Button>
            <Button variant={live.status === 'disabled' ? 'success' : 'ghost'} onClick={toggleAccess}>
              {live.status === 'disabled' ? <><CheckCircle2 className="w-4 h-4" /> Restore access</> : <><Ban className="w-4 h-4" /> Disable access</>}
            </Button>
          </div>
        )}
        <SuccessNote>{info}</SuccessNote>
        <ErrorNote>{error}</ErrorNote>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Businesses
// ---------------------------------------------------------------------------
function BusinessesTab({ businesses, machines, users, setEditing }) {
  const [filter, setFilter] = useState('all');
  const list = businesses.items.filter((b) => filter === 'all' || (b.status || 'active') === filter)
    .sort((a, b) => (a.businessName || '').localeCompare(b.businessName || ''));
  return (
    <div>
      <SectionHeader title="Businesses" count={list.length}>
        <Filter value={filter} onChange={setFilter} options={['all', 'active', 'onboarding', 'inactive']} />
        <Button variant="secondary" onClick={() => exportCsv(list, 'businesses', [
          { label: 'Business', get: (b) => b.businessName }, { label: 'Type', get: (b) => b.businessType }, { label: 'Status', get: (b) => b.status },
          { label: 'Contact', get: (b) => b.primaryContact?.name }, { label: 'Email', get: (b) => b.primaryContact?.email }, { label: 'Phone', get: (b) => b.primaryContact?.phone },
          { label: 'Address', get: (b) => [b.primaryLocation?.address, b.primaryLocation?.city, b.primaryLocation?.state, b.primaryLocation?.zip].filter(Boolean).join(', ') },
          { label: 'Machines', get: (b) => machines.items.filter((m) => m.businessId === b.id).map(machineLabel).join(', ') },
        ])}><Download className="w-4 h-4" /> CSV</Button>
        <Button onClick={() => setEditing({ type: 'business', item: null })}><Plus className="w-4 h-4" /> Add business</Button>
      </SectionHeader>
      <LoadState source={businesses}>
        <Card>
          {list.length === 0 && <Empty icon={Building2} title="No businesses yet" text="Onboarding a client creates one automatically." />}
          {list.map((b) => {
            const ms = machines.items.filter((m) => m.businessId === b.id);
            const us = users.items.filter((u) => u.businessId === b.id);
            return (
              <Row key={b.id} onClick={() => setEditing({ type: 'business', item: b })}>
                <div className="flex-1 min-w-0">
                  <p className="font-semibold truncate">{b.businessName}</p>
                  <p className="text-xs text-gray-500 truncate">{b.primaryContact?.name} · {[b.primaryLocation?.address, b.primaryLocation?.city].filter(Boolean).join(', ')}</p>
                </div>
                <div className="text-sm text-gray-400 sm:w-48">{ms.length} machine{ms.length === 1 ? '' : 's'} · {us.length} user{us.length === 1 ? '' : 's'}</div>
                <StatusBadge status={b.status || 'active'} />
              </Row>
            );
          })}
        </Card>
      </LoadState>
    </div>
  );
}

function BusinessModal({ item, onClose, users, machines, noteFor, saveNote, flash, setEditing, setWizard, me }) {
  const isNew = !item;
  const b = item || {};
  const [f, setF] = useState({
    businessName: b.businessName || '', businessType: b.businessType || 'other', status: b.status || 'active',
    contactName: b.primaryContact?.name || '', contactEmail: b.primaryContact?.email || '', contactPhone: b.primaryContact?.phone || '',
    address: b.primaryLocation?.address || '', city: b.primaryLocation?.city || '', state: b.primaryLocation?.state || 'MD', zip: b.primaryLocation?.zip || '',
    primaryContactUserId: b.primaryContactUserId || '',
    notes: isNew ? '' : noteFor('business', b.id, b.notes),
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const bizUsers = users.items.filter((u) => u.businessId === b.id);
  const bizMachines = machines.items.filter((m) => m.businessId === b.id);

  const save = async () => {
    if (!f.businessName.trim()) { setError('Business name is required.'); return; }
    setSaving(true); setError('');
    const data = {
      businessName: f.businessName.trim(), businessType: f.businessType, status: f.status,
      primaryContact: { name: f.contactName.trim(), email: f.contactEmail.trim().toLowerCase(), phone: f.contactPhone.replace(/\D/g, '') },
      primaryLocation: { address: f.address.trim(), city: f.city.trim(), state: f.state.trim().toUpperCase(), zip: f.zip.trim() },
      primaryContactUserId: f.primaryContactUserId || null,
      updatedAt: serverTimestamp(),
    };
    try {
      if (isNew) {
        const r = await addDoc(collection(db, 'businesses'), { ...data, users: [], machines: [], settings: { allowEmployeeAccess: true, notifyOnRestock: true, preferredContactMethod: 'email' }, createdAt: serverTimestamp() });
        if (f.notes) await saveNote('business', r.id, f.notes);
      } else {
        await updateDoc(doc(db, 'businesses', b.id), data);
        // keep client profiles' business name in sync
        if (data.businessName !== b.businessName) {
          await Promise.all(bizUsers.map((u) => updateDoc(doc(db, 'users', u.id), { businessName: data.businessName, updatedAt: serverTimestamp() })));
        }
        if (f.notes !== noteFor('business', b.id, b.notes)) await saveNote('business', b.id, f.notes, b.notes !== undefined ? 'businesses' : null);
      }
      flash(isNew ? 'Business added' : 'Saved');
      onClose();
    } catch (e) { setError(friendlyError(e)); } finally { setSaving(false); }
  };

  const remove = async () => {
    if (bizMachines.length || bizUsers.length) { setError('Unlink its machines and users first (or set the status to inactive instead).'); return; }
    await deleteDoc(doc(db, 'businesses', b.id));
    flash('Business deleted');
    onClose();
  };

  return (
    <Modal title={isNew ? 'Add business' : f.businessName || 'Business'} wide onClose={onClose}
      footer={<>{!isNew && <ConfirmButton onConfirm={remove} />}<Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={save} loading={saving}>{isNew ? 'Add business' : 'Save changes'}</Button></>}>
      <div className="grid sm:grid-cols-2 gap-4">
        <Field label="Business name" required className="sm:col-span-2"><Input value={f.businessName} onChange={set('businessName')} /></Field>
        <Field label="Type"><Select value={f.businessType} onChange={set('businessType')}>{BUSINESS_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}</Select></Field>
        <Field label="Status"><Select value={f.status} onChange={set('status')}>{['active', 'onboarding', 'inactive'].map((s) => <option key={s} value={s}>{s}</option>)}</Select></Field>
        <Field label="Contact name"><Input value={f.contactName} onChange={set('contactName')} /></Field>
        <Field label="Contact phone"><Input inputMode="numeric" value={f.contactPhone} onChange={(e) => setF({ ...f, contactPhone: e.target.value.replace(/\D/g, '').slice(0, 10) })} /></Field>
        <Field label="Contact email" className="sm:col-span-2"><Input type="email" value={f.contactEmail} onChange={set('contactEmail')} /></Field>
        <Field label="Street address" className="sm:col-span-2"><Input value={f.address} onChange={set('address')} /></Field>
        <div className="grid grid-cols-6 gap-3 sm:col-span-2">
          <Field label="City" className="col-span-3"><Input value={f.city} onChange={set('city')} /></Field>
          <Field label="State" className="col-span-1"><Input value={f.state} maxLength={2} onChange={set('state')} /></Field>
          <Field label="ZIP" className="col-span-2"><Input inputMode="numeric" value={f.zip} onChange={(e) => setF({ ...f, zip: e.target.value.replace(/\D/g, '').slice(0, 5) })} /></Field>
        </div>
        {!isNew && bizUsers.length > 0 && (
          <Field label="Primary portal user" className="sm:col-span-2">
            <Select value={f.primaryContactUserId} onChange={set('primaryContactUserId')}>
              <option value="">None</option>
              {bizUsers.map((u) => <option key={u.id} value={u.id}>{fullName(u)} ({u.email})</option>)}
            </Select>
          </Field>
        )}
        <div className="sm:col-span-2"><NotesField value={f.notes} onChange={(v) => setF({ ...f, notes: v })} /></div>
        {!isNew && (
          <div className="sm:col-span-2 grid sm:grid-cols-2 gap-3">
            <div className="bg-slate-800 rounded-lg p-3">
              <p className="text-xs uppercase text-gray-500 mb-2">Machines</p>
              {bizMachines.length === 0 && <p className="text-sm text-gray-500">None</p>}
              {bizMachines.map((m) => <button key={m.id} className="block text-sm text-blue-300 hover:underline" onClick={() => setEditing({ type: 'machine', item: m })}>{machineLabel(m)} · {m.status}</button>)}
              <button className="text-sm text-gray-400 hover:text-white mt-2" onClick={() => setEditing({ type: 'machine', item: { __new: true, businessId: b.id } })}>+ Add machine</button>
            </div>
            <div className="bg-slate-800 rounded-lg p-3">
              <p className="text-xs uppercase text-gray-500 mb-2">Portal users</p>
              {bizUsers.length === 0 && <p className="text-sm text-gray-500">None</p>}
              {bizUsers.map((u) => <button key={u.id} className="block text-sm text-blue-300 hover:underline" onClick={() => setEditing({ type: 'user', item: u })}>{fullName(u)}</button>)}
              <button className="text-sm text-gray-400 hover:text-white mt-2" onClick={() => { onClose(); setWizard({ businessId: b.id }); }}>+ Invite someone</button>
            </div>
            <div className="sm:col-span-2"><AdminDocuments businessId={b.id} businessName={b.businessName} me={me} flash={flash} /></div>
          </div>
        )}
        <div className="sm:col-span-2"><ErrorNote>{error}</ErrorNote></div>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Machines
// ---------------------------------------------------------------------------
function MachinesTab({ machines, businesses, setEditing }) {
  const [filter, setFilter] = useState('all');
  const bizName = (id) => businesses.items.find((b) => b.id === id)?.businessName;
  const list = machines.items.filter((m) => filter === 'all' || m.status === filter).sort((a, b) => (a.machineId || '').localeCompare(b.machineId || ''));
  return (
    <div>
      <SectionHeader title="Machines" count={list.length}>
        <Filter value={filter} onChange={setFilter} options={['all', ...MACHINE_STATUSES]} />
        <Button variant="secondary" onClick={() => exportCsv(list, 'machines', [
          { label: 'Machine ID', get: (m) => m.machineId }, { label: 'Business', get: (m) => bizName(m.businessId) }, { label: 'Type', get: (m) => m.machineType },
          { label: 'Status', get: (m) => m.status }, { label: 'Spot', get: (m) => m.facilityLocation }, { label: 'Address', get: (m) => [m.location?.address, m.location?.city].filter(Boolean).join(', ') },
          { label: 'Installed', get: (m) => fmtDate(m.installDate) }, { label: 'Contract end', get: (m) => fmtDate(m.contractEndDate) }, { label: 'Last restock', get: (m) => fmtDate(m.stats?.lastRestocked) },
        ])}><Download className="w-4 h-4" /> CSV</Button>
        <Button onClick={() => setEditing({ type: 'machine', item: { __new: true } })}><Plus className="w-4 h-4" /> Add machine</Button>
      </SectionHeader>
      <LoadState source={machines}>
        <Card>
          {list.length === 0 && <Empty icon={Zap} title="No machines yet" />}
          {list.map((m) => (
            <Row key={m.id} onClick={() => setEditing({ type: 'machine', item: m })}>
              <div className="flex-1 min-w-0">
                <p className="font-semibold"><span className="font-mono">{m.machineId}</span>{m.facilityLocation && <span className="text-gray-300 font-normal"> ({m.facilityLocation})</span>}</p>
                <p className="text-xs text-gray-500 truncate">{MACHINE_TYPES.find((t) => t.value === m.machineType)?.label || m.machineType} · {m.facilityLocation || m.location?.address || 'No location'}</p>
              </div>
              <div className="text-sm text-gray-300 sm:w-56 truncate">{bizName(m.businessId) || <span className="text-yellow-300">No business</span>}</div>
              <div className="text-xs text-gray-500 sm:w-32">{m.stats?.lastRestocked ? `Restocked ${timeAgo(m.stats.lastRestocked)}` : ''}</div>
              <StatusBadge status={m.status} />
            </Row>
          ))}
        </Card>
      </LoadState>
    </div>
  );
}

function MachineModal({ item, onClose, businesses, users, machines, noteFor, saveNote, flash }) {
  const isNew = !!item?.__new;
  const m = isNew ? {} : (machines.items.find((x) => x.id === item.id) || item);
  const knownSpot = !m.facilityLocation || FACILITY_LOCATIONS.includes(m.facilityLocation);
  const [f, setF] = useState({
    machineId: m.machineId || '', businessId: m.businessId || item?.businessId || '', assignedUsers: m.assignedUsers || [],
    machineType: m.machineType || 'combo', status: m.status || (isNew ? 'pending-install' : 'active'),
    facilityLocation: knownSpot ? (m.facilityLocation || '') : 'custom', facilityCustom: knownSpot ? '' : m.facilityLocation,
    address: m.location?.address || '', city: m.location?.city || '', state: m.location?.state || 'MD', zip: m.location?.zip || '',
    installDate: toInputDate(m.installDate), contractEndDate: toInputDate(m.contractEndDate), lastRestocked: toInputDate(m.stats?.lastRestocked),
    contractPdfUrl: m.contractPdfUrl || '', notes: isNew ? '' : noteFor('machine', m.id, m.notes),
  });
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const biz = businesses.items.find((b) => b.id === f.businessId);
  const bizUsers = users.items.filter((u) => u.businessId === f.businessId && u.role !== 'admin');

  const useBizAddress = () => {
    if (!biz?.primaryLocation) return;
    const l = biz.primaryLocation;
    setF({ ...f, address: l.address || '', city: l.city || '', state: l.state || 'MD', zip: l.zip || '' });
  };

  const upload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.type !== 'application/pdf') { setError('Please choose a PDF file.'); return; }
    if (file.size > 15 * 1024 * 1024) { setError('PDF must be under 15 MB.'); return; }
    setUploading(true); setError('');
    try {
      const r = storageRef(storage, `contracts/${f.machineId || 'machine'}_${Date.now()}.pdf`);
      await uploadBytes(r, file, { contentType: 'application/pdf' });
      setF((prev) => ({ ...prev, contractPdfUrl: '' }));
      const url = await getDownloadURL(r);
      setF((prev) => ({ ...prev, contractPdfUrl: url }));
    } catch (err) { setError(`Upload failed: ${friendlyError(err)}`); } finally { setUploading(false); }
  };

  const save = async () => {
    const id = (f.machineId || '').trim().toUpperCase() || nextMachineId(machines.items.map((x) => x.machineId || x.id));
    if (isNew && !MACHINE_ID_RE.test(id)) { setError('Machine IDs look like VM123: "VM" and 3 to 5 numbers. Leave it blank to get the next one.'); return; }
    if (isNew && machines.items.some((x) => x.id === id)) { setError(`Machine ID ${id} already exists.`); return; }
    if (f.facilityLocation === 'custom' && !f.facilityCustom.trim()) { setError('Type the custom spot or pick one.'); return; }
    setSaving(true); setError('');
    const ts = (v) => (v ? Timestamp.fromDate(new Date(`${v}T12:00:00`)) : null);
    const data = {
      machineId: id,
      businessId: f.businessId || null,
      assignedUsers: f.assignedUsers.filter((u) => bizUsers.some((x) => x.id === u)),
      primaryContact: f.assignedUsers[0] || null,
      machineType: f.machineType,
      status: f.status,
      facilityLocation: f.facilityLocation === 'custom' ? f.facilityCustom.trim() : f.facilityLocation,
      location: { address: f.address.trim(), city: f.city.trim(), state: f.state.trim().toUpperCase(), zip: f.zip.trim() },
      installDate: ts(f.installDate),
      contractEndDate: ts(f.contractEndDate),
      contractPdfUrl: f.contractPdfUrl || null,
      'stats.lastRestocked': ts(f.lastRestocked),
      updatedAt: serverTimestamp(),
    };
    try {
      if (isNew) {
        const { 'stats.lastRestocked': lr, ...rest } = data;
        await setDoc(doc(db, 'machines', id), { ...rest, stats: { totalSales: 0, totalTransactions: 0, lastRestocked: lr }, contractSignedDate: null, machinePhotoUrl: null, createdAt: serverTimestamp() });
      } else {
        await updateDoc(doc(db, 'machines', m.id), data);
      }
      // keep businesses.machines arrays in sync
      const oldBiz = isNew ? null : m.businessId;
      if (f.businessId && f.businessId !== oldBiz) {
        const nb = businesses.items.find((b) => b.id === f.businessId);
        await updateDoc(doc(db, 'businesses', f.businessId), { machines: Array.from(new Set([...(nb?.machines || []), id])), updatedAt: serverTimestamp() });
      }
      if (oldBiz && oldBiz !== f.businessId) {
        const ob = businesses.items.find((b) => b.id === oldBiz);
        if (ob) await updateDoc(doc(db, 'businesses', oldBiz), { machines: (ob.machines || []).filter((x) => x !== id), updatedAt: serverTimestamp() });
      }
      const prevNote = isNew ? '' : noteFor('machine', m.id, m.notes);
      if (f.notes !== prevNote) await saveNote('machine', id, f.notes, !isNew && m.notes !== undefined ? 'machines' : null);
      flash(isNew ? 'Machine added' : 'Saved');
      onClose();
    } catch (e) { setError(friendlyError(e)); } finally { setSaving(false); }
  };

  const remove = async () => {
    await deleteDoc(doc(db, 'machines', m.id));
    if (m.businessId) {
      const ob = businesses.items.find((b) => b.id === m.businessId);
      if (ob) await updateDoc(doc(db, 'businesses', m.businessId), { machines: (ob.machines || []).filter((x) => x !== m.id) });
    }
    flash('Machine deleted');
    onClose();
  };

  return (
    <Modal title={isNew ? 'Add machine' : `Machine ${machineLabel(m)}`} wide onClose={onClose}
      footer={<>{!isNew && <ConfirmButton onConfirm={remove} />}<Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={save} loading={saving} disabled={uploading}>{isNew ? 'Add machine' : 'Save changes'}</Button></>}>
      <div className="grid sm:grid-cols-2 gap-4">
        <Field label="Machine ID" hint={isNew ? `Leave blank for the next one (${nextMachineId(machines.items.map((x) => x.machineId || x.id))}).` : 'IDs cannot be changed.'}><Input value={f.machineId} onChange={set('machineId')} disabled={!isNew} className="font-mono" placeholder={isNew ? nextMachineId(machines.items.map((x) => x.machineId || x.id)) : ''} /></Field>
        <Field label="Status"><Select value={f.status} onChange={set('status')}>{MACHINE_STATUSES.map((s) => <option key={s} value={s}>{s.replace('-', ' ')}</option>)}</Select></Field>
        <Field label="Business" className="sm:col-span-2">
          <Select value={f.businessId} onChange={(e) => setF({ ...f, businessId: e.target.value, assignedUsers: [] })}>
            <option value="">No business</option>
            {businesses.items.map((b) => <option key={b.id} value={b.id}>{b.businessName}</option>)}
          </Select>
        </Field>
        {bizUsers.length > 0 && (
          <Field label="Client contacts for this machine" className="sm:col-span-2" hint="Everyone at the business can see it; these are the main contacts.">
            <div className="flex flex-wrap gap-2">
              {bizUsers.map((u) => (
                <label key={u.id} className="flex items-center gap-2 bg-slate-800 px-3 py-2 rounded-lg text-sm">
                  <input type="checkbox" checked={f.assignedUsers.includes(u.id)} onChange={(e) => setF({ ...f, assignedUsers: e.target.checked ? [...f.assignedUsers, u.id] : f.assignedUsers.filter((x) => x !== u.id) })} />
                  {fullName(u)}
                </label>
              ))}
            </div>
          </Field>
        )}
        <Field label="Type"><Select value={f.machineType} onChange={set('machineType')}>{MACHINE_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}</Select></Field>
        <Field label="Location description" hint={`Shows as ${f.machineId || 'VM123'} (${(f.facilityLocation === 'custom' ? f.facilityCustom : f.facilityLocation) || 'Entrance'})`}>
          <Select value={f.facilityLocation} onChange={set('facilityLocation')}>
            <option value="">Not set</option>
            {FACILITY_LOCATIONS.map((l) => <option key={l} value={l}>{l}</option>)}
            <option value="custom">Other...</option>
          </Select>
        </Field>
        {f.facilityLocation === 'custom' && <Field label="Custom location description" className="sm:col-span-2"><Input value={f.facilityCustom} onChange={set('facilityCustom')} placeholder="e.g. 2nd floor kitchen" maxLength={40} /></Field>}
        <div className="sm:col-span-2 flex justify-between items-end">
          <span className="text-sm font-medium text-gray-300">Address</span>
          {biz?.primaryLocation?.address && <button type="button" className="text-xs text-blue-300" onClick={useBizAddress}>Use business address</button>}
        </div>
        <Field label="Street" className="sm:col-span-2"><Input value={f.address} onChange={set('address')} /></Field>
        <div className="grid grid-cols-6 gap-3 sm:col-span-2">
          <Field label="City" className="col-span-3"><Input value={f.city} onChange={set('city')} /></Field>
          <Field label="State" className="col-span-1"><Input value={f.state} maxLength={2} onChange={set('state')} /></Field>
          <Field label="ZIP" className="col-span-2"><Input inputMode="numeric" value={f.zip} onChange={(e) => setF({ ...f, zip: e.target.value.replace(/\D/g, '').slice(0, 5) })} /></Field>
        </div>
        <Field label="Install date"><Input type="date" value={f.installDate} onChange={set('installDate')} /></Field>
        <Field label="Contract end"><Input type="date" value={f.contractEndDate} onChange={set('contractEndDate')} /></Field>
        <Field label="Last restocked">
          <div className="flex gap-2">
            <Input type="date" value={f.lastRestocked} onChange={set('lastRestocked')} />
            <Button type="button" variant="secondary" onClick={() => setF({ ...f, lastRestocked: new Date().toISOString().split('T')[0] })}>Today</Button>
          </div>
        </Field>
        <Field label="Contract PDF">
          <div className="flex flex-wrap gap-2 items-center">
            <label className="inline-flex items-center gap-2 px-3 py-2.5 rounded-lg bg-slate-700 hover:bg-slate-600 cursor-pointer text-sm font-semibold">
              <Upload className="w-4 h-4" /> {uploading ? 'Uploading...' : f.contractPdfUrl ? 'Replace PDF' : 'Upload PDF'}
              <input type="file" accept="application/pdf" className="hidden" onChange={upload} disabled={uploading} />
            </label>
            {f.contractPdfUrl && <a href={f.contractPdfUrl} target="_blank" rel="noopener noreferrer" className="text-sm text-blue-300 inline-flex items-center gap-1">View <ExternalLink className="w-3 h-3" /></a>}
          </div>
        </Field>
        <div className="sm:col-span-2"><NotesField value={f.notes} onChange={(v) => setF({ ...f, notes: v })} /></div>
        <div className="sm:col-span-2"><ErrorNote>{error}</ErrorNote></div>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Website service requests (leads)
// ---------------------------------------------------------------------------
const LEAD_STATUSES = ['pending', 'contacted', 'converted', 'declined'];
function LeadsTab({ leads, setEditing }) {
  const [filter, setFilter] = useState('all');
  const norm = (s) => String(s || 'pending').toLowerCase();
  const list = leads.items.filter((r) => filter === 'all' || norm(r.status) === filter).sort(byDateDesc('submittedAt'));
  return (
    <div>
      <SectionHeader title="Service requests (website form)" count={list.length}>
        <Filter value={filter} onChange={setFilter} options={['all', ...LEAD_STATUSES]} />
        <Button variant="secondary" onClick={() => exportCsv(list, 'service-requests', [
          { label: 'Submitted', get: (r) => fmtDate(r.submittedAt, true) }, { label: 'Business', get: (r) => r.businessName }, { label: 'Name', get: (r) => `${r.firstName || ''} ${r.lastName || ''}` },
          { label: 'Email', get: (r) => r.email }, { label: 'Phone', get: (r) => r.phone }, { label: 'Address', get: (r) => [r.address, r.city, r.state, r.zip].filter(Boolean).join(', ') },
          { label: 'Location type', get: (r) => r.locationType }, { label: 'People per day', get: (r) => r.dailyPeopleCount }, { label: 'Status', get: (r) => r.status },
        ])}><Download className="w-4 h-4" /> CSV</Button>
      </SectionHeader>
      <LoadState source={leads}>
        <Card>
          {list.length === 0 && <Empty icon={FileText} title="No service requests" text="Submissions from the Request Services form show up here and in your email." />}
          {list.map((r) => (
            <Row key={r.id} onClick={() => setEditing({ type: 'lead', item: r })}>
              <div className="flex-1 min-w-0">
                <p className="font-semibold truncate">{r.businessName || 'No business name'}</p>
                <p className="text-xs text-gray-500 truncate">{r.firstName} {r.lastName} · {r.email} · {fmtPhone(r.phone)}</p>
              </div>
              <div className="text-xs text-gray-500 sm:w-28">{timeAgo(r.submittedAt)}</div>
              <StatusBadge status={norm(r.status)} />
            </Row>
          ))}
        </Card>
      </LoadState>
    </div>
  );
}

function LeadModal({ item, onClose, leads, flash, setWizard, noteFor, saveNote }) {
  const r = leads.items.find((x) => x.id === item.id) || item;
  const [status, setStatus] = useState(String(r.status || 'pending').toLowerCase());
  const [notes, setNotes] = useState(noteFor('lead', r.id, r.adminNotes));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const other = (v, o) => (v === 'Other' && o ? `Other: ${o}` : v);
  const detail = [
    ['Contact', `${r.firstName || ''} ${r.lastName || ''}`], ['Email', r.email], ['Phone', fmtPhone(r.phone)],
    ['Address', [r.address, r.city, r.state, r.zip].filter(Boolean).join(', ')], ['Location type', other(r.locationType, r.locationTypeOther)],
    ['Has vending now', r.hasVending], ['People per day', r.dailyPeopleCount], ['Preferred contact', other(r.contactMethod, r.contactMethodOther)],
    ['Heard about us', r.hearAbout], ['Referral', r.referral], ['Additional info', r.additionalInfo], ['Submitted', fmtDate(r.submittedAt, true)],
  ];
  const save = async () => {
    setSaving(true); setError('');
    try {
      await updateDoc(doc(db, 'serviceRequests', r.id), { status, updatedAt: serverTimestamp() });
      if (notes !== noteFor('lead', r.id, r.adminNotes)) await saveNote('lead', r.id, notes);
      flash('Saved'); onClose();
    } catch (e) { setError(friendlyError(e)); } finally { setSaving(false); }
  };
  const remove = async () => { await deleteDoc(doc(db, 'serviceRequests', r.id)); flash('Deleted'); onClose(); };
  const onboard = () => {
    onClose();
    setWizard({ firstName: r.firstName, lastName: r.lastName, email: r.email, phone: r.phone, businessName: r.businessName, address: r.address, city: r.city, state: r.state, zip: r.zip });
  };
  return (
    <Modal title={r.businessName || 'Service request'} subtitle="From the website Request Services form" wide onClose={onClose}
      footer={<><ConfirmButton onConfirm={remove} /><Button variant="ghost" onClick={onClose}>Close</Button><Button onClick={save} loading={saving}>Save</Button></>}>
      <div className="space-y-4">
        <div className="grid sm:grid-cols-2 gap-x-6 gap-y-2 text-sm">
          {detail.filter(([, v]) => v && String(v).trim()).map(([k, v]) => (
            <div key={k} className={k === 'Additional info' ? 'sm:col-span-2' : ''}><span className="text-gray-500">{k}: </span><span className="break-words">{v}</span></div>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          {r.phone && <a className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-slate-700 text-sm font-semibold" href={`tel:${r.phone}`}>Call</a>}
          {r.email && <a className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-slate-700 text-sm font-semibold" href={`mailto:${r.email}?subject=${encodeURIComponent('InnoVend vending machine for ' + (r.businessName || 'your business'))}`}><Mail className="w-4 h-4" /> Email</a>}
          <Button variant="success" onClick={onboard}><UserPlus className="w-4 h-4" /> Onboard this lead</Button>
        </div>
        <Field label="Status"><Select value={status} onChange={(e) => setStatus(e.target.value)}>{LEAD_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}</Select></Field>
        <NotesField value={notes} onChange={setNotes} />
        <ErrorNote>{error}</ErrorNote>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Inbox: client portal requests + website feedback
// ---------------------------------------------------------------------------
const REQ_LABELS = { restock: 'Restock', product: 'Product request', issue: 'Problem', refund: 'Refund', service: 'Service visit', billing: 'Billing', other: 'Other' };
function InboxTab({ clientRequests, feedback, setEditing, machines }) {
  const [view, setView] = useState('client');
  const [filter, setFilter] = useState('open');
  const reqs = clientRequests.items.filter((r) => filter === 'all' || (filter === 'open' ? !['resolved', 'closed'].includes(r.status) : r.status === filter)).sort(byDateDesc('createdAt'));
  const fbs = feedback.items.filter((r) => filter === 'all' || (filter === 'open' ? !['resolved', 'closed'].includes(r.status || 'new') : (r.status || 'new') === filter)).map((r) => ({ ...r, submittedAt: r.submittedAt || r.timestamp })).sort(byDateDesc('submittedAt'));
  return (
    <div>
      <SectionHeader title="Inbox">
        <div className="flex bg-slate-800 rounded-lg p-1">
          {[['client', `Client requests (${clientRequests.items.filter((r) => r.status === 'new').length})`], ['feedback', `Website feedback (${feedback.items.filter((r) => !r.status || r.status === 'new').length})`]].map(([id, label]) => (
            <button key={id} onClick={() => setView(id)} className={cx('px-3 py-1.5 rounded-md text-sm font-semibold', view === id ? 'bg-blue-500' : 'text-gray-400')}>{label}</button>
          ))}
        </div>
        <Select value={filter} onChange={(e) => setFilter(e.target.value)} className="!w-auto !py-2 text-sm">
          <option value="open">Open</option><option value="new">New</option><option value="in-progress">In progress</option><option value="resolved">Resolved</option><option value="all">All</option>
        </Select>
      </SectionHeader>
      {view === 'client' ? (
        <LoadState source={clientRequests}>
          <Card>
            {reqs.length === 0 && <Empty icon={Inbox} title="No client requests" text="Requests clients send from their portal land here and in your email." />}
            {reqs.map((r) => (
              <Row key={r.id} onClick={() => setEditing({ type: 'clientRequest', item: r })}>
                <div className="flex-1 min-w-0">
                  <p className="font-semibold truncate">{r.subject || REQ_LABELS[r.type]}</p>
                  <p className="text-xs text-gray-500 truncate">{REQ_LABELS[r.type] || r.type} · {r.businessName} · {r.userName}{r.machineId ? ` · ${machineLabel(machines.items.find((x) => x.id === r.machineId) || { machineId: r.machineId })}` : ''}</p>
                </div>
                <div className="text-xs text-gray-500 sm:w-24">{timeAgo(r.createdAt)}</div>
                <div className="flex gap-2">{r.urgency === 'urgent' && <Badge color="red">urgent</Badge>}<StatusBadge status={r.status} /></div>
              </Row>
            ))}
          </Card>
        </LoadState>
      ) : (
        <LoadState source={feedback}>
          <Card>
            {fbs.length === 0 && <Empty icon={MessageSquare} title="No feedback" />}
            {fbs.map((r) => (
              <Row key={r.id} onClick={() => setEditing({ type: 'feedback', item: r })}>
                <div className="flex-1 min-w-0">
                  <p className="font-semibold truncate">{r.subject || (r.description || '').slice(0, 60)}</p>
                  <p className="text-xs text-gray-500 truncate">{r.type} · {r.userEmail || r.contactEmail || 'anonymous'}</p>
                </div>
                <div className="text-xs text-gray-500 sm:w-24">{timeAgo(r.submittedAt || r.timestamp)}</div>
                <StatusBadge status={r.status || 'new'} />
              </Row>
            ))}
          </Card>
        </LoadState>
      )}
    </div>
  );
}

function ClientRequestModal({ item, onClose, clientRequests, flash, machines }) {
  const r = clientRequests.items.find((x) => x.id === item.id) || item;
  const [status, setStatus] = useState(r.status || 'new');
  const [reply, setReply] = useState(r.adminReply || '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const save = async () => {
    setSaving(true); setError('');
    try {
      await updateDoc(doc(db, 'clientRequests', r.id), {
        status, adminReply: reply.trim(), updatedAt: serverTimestamp(),
        ...(status === 'resolved' && r.status !== 'resolved' ? { resolvedAt: serverTimestamp() } : {}),
      });
      flash(status !== r.status && ['in-progress', 'resolved'].includes(status) ? 'Saved. The client was emailed.' : 'Saved');
      onClose();
    } catch (e) { setError(friendlyError(e)); } finally { setSaving(false); }
  };
  const remove = async () => { await deleteDoc(doc(db, 'clientRequests', r.id)); flash('Deleted'); onClose(); };
  return (
    <Modal title={r.subject || REQ_LABELS[r.type] || 'Request'} subtitle={`${REQ_LABELS[r.type] || r.type} · ${r.businessName} · ${fmtDate(r.createdAt, true)}`} onClose={onClose}
      footer={<><ConfirmButton onConfirm={remove} /><Button variant="ghost" onClick={onClose}>Close</Button><Button onClick={save} loading={saving}>Save</Button></>}>
      <div className="space-y-4">
        <div className="text-sm space-y-1">
          <p><span className="text-gray-500">From: </span>{r.userName} · <a className="text-blue-300" href={`mailto:${r.userEmail}`}>{r.userEmail}</a>{r.userPhone && <> · <a className="text-blue-300" href={`tel:${r.userPhone}`}>{fmtPhone(r.userPhone)}</a></>}</p>
          {r.machineId && <p><span className="text-gray-500">Machine: </span>{machineLabel(machines.items.find((x) => x.id === r.machineId) || { machineId: r.machineId })}</p>}
          {r.urgency && <p><span className="text-gray-500">Urgency: </span>{r.urgency}</p>}
          {r.preferredTime && <p><span className="text-gray-500">Best time: </span>{r.preferredTime}</p>}
        </div>
        <div className="bg-slate-800 rounded-lg p-3 text-sm whitespace-pre-wrap">{r.message}</div>
        <Field label="Status" hint="Moving to In progress or Resolved emails the client automatically.">
          <Select value={status} onChange={(e) => setStatus(e.target.value)}>
            {['new', 'in-progress', 'resolved', 'closed'].map((s) => <option key={s} value={s}>{s.replace('-', ' ')}</option>)}
          </Select>
        </Field>
        <Field label="Reply to client (included in the email and shown in their portal)">
          <Textarea value={reply} onChange={(e) => setReply(e.target.value)} placeholder="We will restock on Thursday morning." />
        </Field>
        <ErrorNote>{error}</ErrorNote>
      </div>
    </Modal>
  );
}

function FeedbackModal({ item, onClose, feedback, flash }) {
  const r = feedback.items.find((x) => x.id === item.id) || item;
  const [status, setStatus] = useState(r.status || 'new');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const save = async () => {
    setSaving(true);
    setError('');
    try { await updateDoc(doc(db, 'feedback', r.id), { status, updatedAt: serverTimestamp() }); flash('Saved'); onClose(); } catch (e) { setError(friendlyError(e)); } finally { setSaving(false); }
  };
  const remove = async () => { await deleteDoc(doc(db, 'feedback', r.id)); flash('Deleted'); onClose(); };
  return (
    <Modal title={r.subject || 'Feedback'} subtitle={`${r.type || 'feedback'} · ${fmtDate(r.submittedAt || r.timestamp, true)}`} onClose={onClose}
      footer={<><ConfirmButton onConfirm={remove} /><Button variant="ghost" onClick={onClose}>Close</Button><Button onClick={save} loading={saving}>Save</Button></>}>
      <div className="space-y-3 text-sm">
        {error && <p className="text-red-400">{error}</p>}
        <div className="bg-slate-800 rounded-lg p-3 whitespace-pre-wrap">{r.description}</div>
        <p><span className="text-gray-500">From: </span>{r.userEmail || r.contactEmail || 'anonymous'}</p>
        {r.url && <p className="break-all"><span className="text-gray-500">Page: </span>{r.url}</p>}
        {r.userAgent && <p className="text-xs text-gray-500 break-all">{r.userAgent}</p>}
        <Field label="Status"><Select value={status} onChange={(e) => setStatus(e.target.value)}>{['new', 'reviewed', 'in-progress', 'resolved'].map((s) => <option key={s} value={s}>{s}</option>)}</Select></Field>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Analytics (ported from the live Mar 2026 build)
// ---------------------------------------------------------------------------
function AnalyticsTab() {
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [live, setLive] = useState([]);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const snap = await getDocs(query(collection(db, 'analytics'), orderBy('timestamp', 'desc'), limit(1000)));
      const views = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      const now = new Date();
      const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      const daysAgo = (n) => { const d = new Date(today); d.setDate(d.getDate() - n); return d; };
      const at = (v) => toDate(v.timestamp);
      const inRange = (from, to) => views.filter((v) => { const t = at(v); return t && t >= from && (!to || t < to); });
      const count = (arr, key, fallback) => Object.entries(arr.reduce((acc, v) => { const k = v[key] || fallback; acc[k] = (acc[k] || 0) + 1; return acc; }, {})).sort((a, b) => b[1] - a[1]);
      const daily = [];
      for (let i = 6; i >= 0; i--) {
        const from = daysAgo(i); const to = daysAgo(i - 1);
        daily.push({ date: from.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }), views: inRange(from, to).length });
      }
      setStats({
        total: views.length,
        today: inRange(today).length,
        yesterday: inRange(daysAgo(1), today).length,
        week: inRange(daysAgo(7)).length,
        month: inRange(daysAgo(30)).length,
        uniqueToday: new Set(inRange(today).map((v) => v.sessionId)).size,
        uniqueWeek: new Set(inRange(daysAgo(7)).map((v) => v.sessionId)).size,
        pages: count(views, 'section', 'Home').slice(0, 10),
        referrers: count(views, 'referrer', 'Direct').slice(0, 5),
        daily,
        recent: views.slice(0, 20),
      });
    } catch (e) { setError(friendlyError(e)); } finally { setLoading(false); }
  }, []);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const unsub = onSnapshot(query(collection(db, 'liveViewers'), orderBy('lastSeen', 'desc')),
      (s) => setLive(s.docs.map((d) => ({ id: d.id, ...d.data() })).filter((v) => toDate(v.lastSeen) > new Date(Date.now() - 2 * 60 * 1000))),
      () => setLive([]));
    return unsub;
  }, []);

  const max = Math.max(1, ...(stats?.daily || []).map((d) => d.views));
  return (
    <div className="space-y-6">
      <SectionHeader title="Site analytics">
        <Button variant="secondary" onClick={load} loading={loading}><RefreshCw className="w-4 h-4" /> Refresh</Button>
      </SectionHeader>
      <ErrorNote>{error}</ErrorNote>
      <Card className="p-4">
        <div className="flex items-center gap-2 mb-3">
          <span className="relative flex h-3 w-3"><span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-green-400 opacity-75" /><span className="relative inline-flex rounded-full h-3 w-3 bg-green-500" /></span>
          <h3 className="font-bold">Live viewers ({live.length})</h3>
        </div>
        {live.length === 0 ? <p className="text-sm text-gray-500">No visitors currently online. Live viewers appear here when customers visit your site.</p> : (
          <div className="space-y-1">{live.map((v) => <div key={v.id} className="flex justify-between text-sm bg-slate-800 rounded-lg px-3 py-2"><span>{v.section || v.page}</span><span className="text-gray-500">{timeAgo(v.lastSeen)}</span></div>)}</div>
        )}
      </Card>
      {stats && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Stat label="Today" value={stats.today} icon={Eye} />
            <Stat label="Yesterday" value={stats.yesterday} icon={Clock} color="purple" />
            <Stat label="Last 7 days" value={stats.week} icon={BarChart3} color="green" />
            <Stat label="Unique visitors (7d)" value={stats.uniqueWeek} icon={Users} color="yellow" />
          </div>
          <Card className="p-4">
            <h3 className="font-bold mb-3">Last 7 days</h3>
            <div className="space-y-2">
              {stats.daily.map((d) => (
                <div key={d.date} className="flex items-center gap-3 text-sm">
                  <span className="w-28 text-gray-400">{d.date}</span>
                  <div className="flex-1 bg-slate-800 rounded h-5"><div className="bg-gradient-to-r from-blue-500 to-cyan-400 h-5 rounded" style={{ width: `${(d.views / max) * 100}%` }} /></div>
                  <span className="w-10 text-right">{d.views}</span>
                </div>
              ))}
            </div>
            <p className="text-xs text-gray-500 mt-3">Last 30 days: {stats.month} views · all time (latest 1000): {stats.total}</p>
          </Card>
          <div className="grid lg:grid-cols-2 gap-6">
            <Card className="p-4"><h3 className="font-bold mb-3">Top pages</h3>{stats.pages.length === 0 ? <p className="text-sm text-gray-500">No page data yet</p> : stats.pages.map(([p, n]) => <div key={p} className="flex justify-between text-sm py-1 border-b border-gray-700/50"><span>{p}</span><span className="text-gray-400">{n}</span></div>)}</Card>
            <Card className="p-4"><h3 className="font-bold mb-3">Top referrers</h3>{stats.referrers.length === 0 ? <p className="text-sm text-gray-500">No referrer data yet</p> : stats.referrers.map(([p, n]) => <div key={p} className="flex justify-between text-sm py-1 border-b border-gray-700/50"><span>{p}</span><span className="text-gray-400">{n}</span></div>)}</Card>
          </div>
          <Card className="p-4">
            <div className="flex justify-between items-center mb-3"><h3 className="font-bold">Recent page views</h3>
              <Button variant="ghost" onClick={() => exportCsv(stats.recent, 'analytics', [{ label: 'Time', get: (v) => fmtDate(v.timestamp, true) }, { label: 'Page', get: (v) => v.page }, { label: 'Section', get: (v) => v.section }, { label: 'Referrer', get: (v) => v.referrer }])}><Download className="w-4 h-4" /> CSV</Button>
            </div>
            {stats.recent.map((v) => <div key={v.id} className="flex justify-between gap-3 text-sm py-1.5 border-b border-gray-700/50"><span className="truncate">{v.section || v.page}</span><span className="text-gray-500 whitespace-nowrap">{v.referrer} · {timeAgo(v.timestamp)}</span></div>)}
          </Card>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Security
// ---------------------------------------------------------------------------
function SecurityTab() {
  const [data, setData] = useState({ failed: [], changes: [], activity: [], errors: [] });
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    setLoading(true);
    const sources = [['failed', 'failedAdminLogins', 'timestamp'], ['changes', 'passwordChanges', 'timestamp'], ['activity', 'adminActivity', 'createdAt']];
    const results = await Promise.allSettled(sources.map(([, c, o]) => getDocs(query(collection(db, c), orderBy(o, 'desc'), limit(50)))));
    const next = { failed: [], changes: [], activity: [], errors: [] };
    results.forEach((r, i) => {
      const [key, c] = sources[i];
      if (r.status === 'fulfilled') next[key] = r.value.docs.map((d) => ({ id: d.id, ...d.data() }));
      else next.errors.push(`${c}: ${friendlyError(r.reason)}`);
    });
    setData(next);
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);
  return (
    <div className="space-y-6">
      <SectionHeader title="Security"><Button variant="secondary" onClick={load} loading={loading}><RefreshCw className="w-4 h-4" /> Refresh</Button></SectionHeader>
      {data.errors.length > 0 && <ErrorNote>{data.errors.join('; ')}</ErrorNote>}
      <Card className="p-4 text-sm text-gray-300 space-y-1">
        <p className="font-bold text-white mb-1">How the portals are protected</p>
        <p>Admin sign in needs your password plus a 6 digit code emailed to you. Sessions end after 30 minutes idle or when the tab closes.</p>
        <p>Client invites need the emailed one time link and the access code you text them. Links expire in 7 days and lock after 5 wrong codes.</p>
        <p>Clients can only see their own business, machines and requests, and cannot change their role or business.</p>
      </Card>
      <Card>
        <div className="p-4 border-b border-gray-700 flex items-center gap-2"><AlertTriangle className="w-4 h-4 text-red-300" /><h3 className="font-bold">Failed admin logins ({data.failed.length})</h3></div>
        {data.failed.length === 0 && <p className="p-4 text-sm text-gray-500">None recorded.</p>}
        {data.failed.map((f) => <div key={f.id} className="px-4 py-2 border-b border-gray-700/50 text-sm flex justify-between gap-3"><span>{f.email} · {f.reason} · {f.ipAddress}</span><span className="text-gray-500 whitespace-nowrap">{fmtDate(f.timestamp, true)}</span></div>)}
      </Card>
      <Card>
        <div className="p-4 border-b border-gray-700"><h3 className="font-bold">Password changes ({data.changes.length})</h3></div>
        {data.changes.length === 0 && <p className="p-4 text-sm text-gray-500">None recorded.</p>}
        {data.changes.map((f) => <div key={f.id} className="px-4 py-2 border-b border-gray-700/50 text-sm flex justify-between gap-3"><span>{f.email}{f.method ? ` · ${f.method}` : ''}</span><span className="text-gray-500 whitespace-nowrap">{fmtDate(f.timestamp, true)}</span></div>)}
      </Card>
      <Card>
        <div className="p-4 border-b border-gray-700"><h3 className="font-bold">Activity log</h3></div>
        {data.activity.length === 0 && <p className="p-4 text-sm text-gray-500">No activity yet.</p>}
        {data.activity.map((a) => <div key={a.id} className="px-4 py-2 border-b border-gray-700/50 text-sm flex justify-between gap-3"><span>{a.summary}</span><span className="text-gray-500 whitespace-nowrap">{fmtDate(a.createdAt, true)}</span></div>)}
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Settings: notification emails + older client codes
// ---------------------------------------------------------------------------
function SettingsTab({ flash }) {
  const [emails, setEmails] = useState(null);
  const [newEmail, setNewEmail] = useState('');
  const [error, setError] = useState('');
  const codes = useCollection('clientCodes');
  const [showCode, setShowCode] = useState(false);

  useEffect(() => onSnapshot(doc(db, 'settings', 'notifications'),
    (s) => setEmails(s.exists() ? (s.data().adminEmails || []) : ['anay.mehta@innovend.net']),
    (e) => { setError(friendlyError(e)); setEmails(['anay.mehta@innovend.net']); }), []);

  const saveEmails = async (list) => {
    setError('');
    try {
      await setDoc(doc(db, 'settings', 'notifications'), { adminEmails: list, updatedAt: serverTimestamp() }, { merge: true });
      flash('Notification emails saved');
    } catch (e) { setError(friendlyError(e)); }
  };
  const add = () => {
    const e = newEmail.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) { setError('Enter a valid email.'); return; }
    if (emails.includes(e)) return;
    saveEmails([...emails, e]);
    setNewEmail('');
  };

  return (
    <div className="space-y-6">
      <Card className="p-4">
        <h3 className="font-bold mb-1">Where notifications go</h3>
        <p className="text-sm text-gray-400 mb-3">Every form on the site emails these addresses: service requests, feedback and bug reports, client portal requests, new sign ups, finished onboardings, and security alerts.</p>
        {emails === null ? <p className="text-sm text-gray-500">Loading...</p> : (
          <div className="space-y-2">
            {emails.map((e) => (
              <div key={e} className="flex justify-between items-center bg-slate-800 rounded-lg px-3 py-2 text-sm">
                <span>{e}</span>
                {emails.length > 1 && <button onClick={() => saveEmails(emails.filter((x) => x !== e))} className="text-gray-400 hover:text-red-300" aria-label={`Remove ${e}`}><X className="w-4 h-4" /></button>}
              </div>
            ))}
            <div className="flex gap-2">
              <Input type="email" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} placeholder="add another email (e.g. your Gmail)" />
              <Button onClick={add}><Plus className="w-4 h-4" /> Add</Button>
            </div>
          </div>
        )}
        <div className="mt-2"><ErrorNote>{error}</ErrorNote></div>
      </Card>

      <Card>
        <div className="p-4 border-b border-gray-700 flex flex-wrap justify-between items-center gap-2">
          <div>
            <h3 className="font-bold">Client codes (older sign up method)</h3>
            <p className="text-xs text-gray-500">Onboarding invites replace these. Kept so existing codes still work.</p>
          </div>
          <Button variant="secondary" onClick={() => setShowCode(true)}><Plus className="w-4 h-4" /> New code</Button>
        </div>
        <LoadState source={codes}>
          {codes.items.length === 0 && <p className="p-4 text-sm text-gray-500">No codes.</p>}
          {codes.items.sort(byDateDesc('createdAt')).map((c) => {
            const expired = c.expiresAt && toDate(c.expiresAt) < new Date();
            return (
              <div key={c.id} className="px-4 py-3 border-b border-gray-700/50 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-sm">
                <div><span className="font-mono font-bold">{c.code || c.id}</span> <span className="text-gray-400">· {c.firstName} {c.lastName} · {c.email} · {c.businessName}</span></div>
                <div className="flex gap-2 items-center">
                  <StatusBadge status={c.used ? 'completed' : expired ? 'expired' : 'active'} />
                  {!c.used && !expired && <Button variant="ghost" onClick={async () => { await updateDoc(doc(db, 'clientCodes', c.id), { expiresAt: Timestamp.now() }); flash('Code expired'); }}>Expire</Button>}
                  <ConfirmButton onConfirm={async () => { await deleteDoc(doc(db, 'clientCodes', c.id)); flash('Code deleted'); }} />
                </div>
              </div>
            );
          })}
        </LoadState>
      </Card>
      {showCode && <CreateCodeModal onClose={() => setShowCode(false)} flash={flash} />}
    </div>
  );
}

function CreateCodeModal({ onClose, flash }) {
  const [f, setF] = useState({ code: `INNO-${Math.random().toString(36).slice(2, 8).toUpperCase()}`, firstName: '', lastName: '', email: '', phone: '', businessName: '', expiresAt: '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = async () => {
    setSaving(true); setError('');
    try { await call('createClientCode')({ ...f, expiresAt: f.expiresAt || null }); flash('Code created'); onClose(); } catch (e) { setError(friendlyError(e)); } finally { setSaving(false); }
  };
  return (
    <Modal title="New client code" subtitle="Tip: the Onboard button is easier and more secure." onClose={onClose}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={save} loading={saving}>Create</Button></>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Code" className="col-span-2"><Input value={f.code} onChange={set('code')} className="font-mono" /></Field>
        <Field label="First name"><Input value={f.firstName} onChange={set('firstName')} /></Field>
        <Field label="Last name"><Input value={f.lastName} onChange={set('lastName')} /></Field>
        <Field label="Email" className="col-span-2"><Input value={f.email} onChange={set('email')} /></Field>
        <Field label="Phone"><Input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value.replace(/\D/g, '').slice(0, 10) })} /></Field>
        <Field label="Expires"><Input type="date" value={f.expiresAt} onChange={set('expiresAt')} /></Field>
        <Field label="Business" className="col-span-2"><Input value={f.businessName} onChange={set('businessName')} /></Field>
        <div className="col-span-2"><ErrorNote>{error}</ErrorNote></div>
      </div>
    </Modal>
  );
}

export { Copy };
