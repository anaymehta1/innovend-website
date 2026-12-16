// InnoVend client portal: what a business sees after onboarding.
import React, { useEffect, useMemo, useState } from 'react';
import { collection, doc, getDoc, onSnapshot, query, where, addDoc, updateDoc, serverTimestamp } from 'firebase/firestore';
import { EmailAuthProvider, reauthenticateWithCredential, updatePassword } from 'firebase/auth';
import {
  Zap, MapPin, Calendar, FileText, Package, AlertTriangle, DollarSign, Wrench, MessageSquare, Plus, Mail, Phone,
  User, KeyRound, CheckCircle2, Clock, ShoppingBasket, ExternalLink, LogOut,
} from 'lucide-react';
import { auth } from '../services/firebase';
import { db } from '../services/db';
import { useAuth } from '../contexts/AuthContext';
import { ClientDocuments, FileLink } from './Documents';
import {
  Modal, Field, Input, Select, Textarea, Button, Card, Empty, ErrorNote, SuccessNote, StatusBadge, Badge,
  fmtDate, timeAgo, toDate, fmtPhone, friendlyError, MACHINE_TYPES, cx,
  isStrongPassword, PasswordChecklist, PASSWORD_RULE_TEXT, machineLabel,
} from './ui';

const CONTACT_EMAIL = 'hello@innovend.net';

export const REQUEST_TYPES = [
  { id: 'restock', label: 'Request a restock', short: 'Restock', icon: Package, hint: 'Running low or out of something?' },
  { id: 'issue', label: 'Report a problem', short: 'Problem', icon: AlertTriangle, hint: 'Out of order, card reader, stuck item...' },
  { id: 'product', label: 'Request a product', short: 'Product', icon: ShoppingBasket, hint: 'Snacks or drinks your people want' },
  { id: 'refund', label: 'Refund for a customer', short: 'Refund', icon: DollarSign, hint: 'Someone paid and did not get their item' },
  { id: 'service', label: 'Schedule a service visit', short: 'Service visit', icon: Wrench, hint: 'Move, clean or inspect the machine' },
  { id: 'other', label: 'Something else', short: 'Other', icon: MessageSquare, hint: 'Billing, contract or anything else' },
];

function useMachines(uid, businessId, legacyMachineId) {
  const [byBiz, setByBiz] = useState([]);
  const [byUser, setByUser] = useState([]);
  const [legacy, setLegacy] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!businessId) { setByBiz([]); return undefined; }
    return onSnapshot(query(collection(db, 'machines'), where('businessId', '==', businessId)),
      (s) => setByBiz(s.docs.map((d) => ({ id: d.id, ...d.data() }))), (e) => setError(friendlyError(e)));
  }, [businessId]);
  useEffect(() => {
    if (!uid) return undefined;
    return onSnapshot(query(collection(db, 'machines'), where('assignedUsers', 'array-contains', uid)),
      (s) => setByUser(s.docs.map((d) => ({ id: d.id, ...d.data() }))), () => {});
  }, [uid]);
  useEffect(() => {
    if (!legacyMachineId) return;
    getDoc(doc(db, 'machines', legacyMachineId)).then((s) => s.exists() && setLegacy({ id: s.id, ...s.data() })).catch(() => {});
  }, [legacyMachineId]);
  const all = useMemo(() => {
    const map = new Map();
    [...byBiz, ...byUser, ...(legacy ? [legacy] : [])].forEach((m) => map.set(m.id, m));
    return [...map.values()].filter((m) => m.status !== 'removed').sort((a, b) => (a.machineId || '').localeCompare(b.machineId || ''));
  }, [byBiz, byUser, legacy]);
  return { machines: all, error };
}

export default function ClientPortal({ onExit }) {
  const { user, userProfile, signOut } = useAuth();
  const [profile, setProfile] = useState(userProfile);
  const [business, setBusiness] = useState(null);
  const [requests, setRequests] = useState([]);
  const [requestType, setRequestType] = useState(null);
  const [showProfile, setShowProfile] = useState(false);
  const [toast, setToast] = useState('');

  // live profile (so admin edits show without a reload)
  useEffect(() => {
    if (!user) return undefined;
    return onSnapshot(doc(db, 'users', user.uid), (s) => s.exists() && setProfile({ uid: s.id, ...s.data() }), () => {});
  }, [user]);

  useEffect(() => {
    if (!profile?.businessId) { setBusiness(null); return undefined; }
    return onSnapshot(doc(db, 'businesses', profile.businessId), (s) => setBusiness(s.exists() ? { id: s.id, ...s.data() } : null), () => setBusiness(null));
  }, [profile?.businessId]);

  useEffect(() => {
    if (!user) return undefined;
    return onSnapshot(query(collection(db, 'clientRequests'), where('userId', '==', user.uid)),
      (s) => setRequests(s.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (toDate(b.createdAt)?.getTime() || Date.now()) - (toDate(a.createdAt)?.getTime() || Date.now()))),
      () => {});
  }, [user]);

  const { machines, error: machineError } = useMachines(user?.uid, profile?.businessId, profile?.machineId);
  const flash = (m) => { setToast(m); setTimeout(() => setToast(''), 4000); };
  const openCount = requests.filter((r) => !['resolved', 'closed'].includes(r.status)).length;
  const businessName = business?.businessName || profile?.businessName;

  if (profile?.status === 'disabled') {
    return (
      <div className="min-h-screen pt-32 px-4 max-w-lg mx-auto text-center">
        <AlertTriangle className="w-12 h-12 text-yellow-300 mx-auto mb-3" />
        <h1 className="text-2xl font-bold mb-2">Portal access paused</h1>
        <p className="text-gray-400">Your InnoVend portal access is currently paused. Please email <a className="text-blue-300" href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a> if you think this is a mistake.</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen pt-20 sm:pt-24 pb-24 px-3 sm:px-6 lg:px-8" data-testid="client-portal">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <p className="text-sm text-blue-300 font-semibold">Client portal</p>
            <h1 className="text-2xl sm:text-4xl font-bold">Hi {profile?.firstName || 'there'}!</h1>
            {businessName && <p className="text-gray-400 mt-1">{businessName}{business?.primaryLocation?.city ? ` · ${business.primaryLocation.city}, ${business.primaryLocation.state || 'MD'}` : ''}</p>}
          </div>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={() => setShowProfile(true)}><User className="w-4 h-4" /> My info</Button>
            <Button variant="ghost" onClick={async () => { await signOut(); onExit && onExit(); }}><LogOut className="w-4 h-4" /> Sign out</Button>
          </div>
        </div>

        {!profile?.businessId && machines.length === 0 && (
          <Card className="p-5 border-yellow-500/40">
            <p className="font-semibold">Your account is not connected to a business yet.</p>
            <p className="text-sm text-gray-400 mt-1">InnoVend will link it shortly. You can still send us a request below, or email <a className="text-blue-300" href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.</p>
          </Card>
        )}

        {/* Quick actions */}
        <div>
          <h2 className="text-lg font-bold mb-3">How can we help?</h2>
          <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
            {REQUEST_TYPES.map((t) => (
              <button key={t.id} onClick={() => setRequestType(t.id)} data-testid={`request-${t.id}`}
                className="text-left p-4 rounded-xl bg-slate-800/60 border border-gray-700 hover:border-blue-400/60 hover:bg-slate-800 transition">
                <t.icon className="w-6 h-6 text-cyan-300 mb-2" />
                <p className="font-semibold">{t.label}</p>
                <p className="text-xs text-gray-500 mt-0.5 hidden sm:block">{t.hint}</p>
              </button>
            ))}
          </div>
        </div>

        {/* Machines */}
        <div>
          <h2 className="text-lg font-bold mb-3">Your machine{machines.length === 1 ? '' : 's'}</h2>
          <ErrorNote>{machineError && `Could not load machines: ${machineError}`}</ErrorNote>
          {machines.length === 0 ? (
            <Card><Empty icon={Zap} title="No machine listed yet" text="Once your machine is scheduled or installed, its details appear here." /></Card>
          ) : (
            <div className="grid md:grid-cols-2 gap-4">
              {machines.map((m) => <MachineCard key={m.id} m={m} onRequest={(type) => setRequestType({ type, machineId: m.machineId })} />)}
            </div>
          )}
        </div>

        {/* Requests */}
        <div>
          <div className="flex justify-between items-center mb-3">
            <h2 className="text-lg font-bold">Your requests {openCount > 0 && <Badge color="blue">{openCount} open</Badge>}</h2>
            <Button variant="secondary" onClick={() => setRequestType('other')}><Plus className="w-4 h-4" /> New</Button>
          </div>
          <Card>
            {requests.length === 0 && <Empty icon={MessageSquare} title="No requests yet" text="Anything you send shows up here so you can track it." />}
            {requests.map((r) => (
              <div key={r.id} className="p-4 border-b border-gray-700/60 last:border-0">
                <div className="flex justify-between gap-3">
                  <div>
                    <p className="font-semibold">{r.subject || REQUEST_TYPES.find((t) => t.id === r.type)?.short}</p>
                    <p className="text-xs text-gray-500">{REQUEST_TYPES.find((t) => t.id === r.type)?.short}{r.machineId ? ` · ${machineLabel(machines.find((x) => x.machineId === r.machineId) || { machineId: r.machineId })}` : ''} · {r.createdAt ? timeAgo(r.createdAt) : 'just now'}</p>
                  </div>
                  <StatusBadge status={r.status} />
                </div>
                {r.adminReply && <div className="mt-2 text-sm bg-blue-500/10 border-l-4 border-blue-400 rounded px-3 py-2"><span className="text-blue-300 font-semibold">InnoVend: </span>{r.adminReply}</div>}
              </div>
            ))}
          </Card>
        </div>

        {/* Documents */}
        <ClientDocuments businessId={profile?.businessId} />

        {/* Contact */}
        <Card className="p-5 grid sm:grid-cols-2 gap-4">
          <div>
            <h3 className="font-bold mb-1">Talk to InnoVend</h3>
            <p className="text-sm text-gray-400">We usually reply within 3 business days. Urgent problems are handled first.</p>
          </div>
          <div className="flex flex-col gap-2">
            <a href={`mailto:${CONTACT_EMAIL}`} className="inline-flex items-center gap-2 text-blue-300"><Mail className="w-4 h-4" /> {CONTACT_EMAIL}</a>
            <a href="https://innovend.net" className="inline-flex items-center gap-2 text-blue-300"><ExternalLink className="w-4 h-4" /> innovend.net</a>
          </div>
        </Card>
      </div>

      {requestType && (
        <RequestModal
          initial={typeof requestType === 'string' ? { type: requestType } : requestType}
          machines={machines}
          profile={profile}
          businessName={businessName}
          onClose={() => setRequestType(null)}
          onSent={() => { setRequestType(null); flash('Request sent. We emailed you a confirmation.'); }}
        />
      )}
      {showProfile && <ProfileModal profile={profile} onClose={() => setShowProfile(false)} onSaved={(m) => { setShowProfile(false); flash(m); }} />}

      {toast && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[70] bg-green-600 text-white px-5 py-3 rounded-xl shadow-xl flex items-center gap-2" role="status">
          <CheckCircle2 className="w-5 h-5" /> {toast}
        </div>
      )}
    </div>
  );
}

function MachineCard({ m, onRequest }) {
  const type = MACHINE_TYPES.find((t) => t.value === m.machineType)?.label || m.machineType || 'Vending machine';
  const end = toDate(m.contractEndDate);
  return (
    <Card className="p-5">
      <div className="flex justify-between items-start gap-3 mb-3">
        <div>
          <p className="text-xs text-gray-500"><span className="font-mono">{m.machineId}</span>{m.facilityLocation ? ` (${m.facilityLocation})` : ''}</p>
          <p className="text-lg font-bold">{type}</p>
        </div>
        <StatusBadge status={m.status === 'pending-install' ? 'pending-install' : m.status} />
      </div>
      <div className="space-y-2 text-sm text-gray-300">
        {(m.facilityLocation || m.location?.address) && (
          <p className="flex gap-2"><MapPin className="w-4 h-4 text-gray-500 flex-shrink-0 mt-0.5" />{[m.facilityLocation, [m.location?.address, m.location?.city].filter(Boolean).join(', ')].filter(Boolean).join(' · ')}</p>
        )}
        {m.installDate && <p className="flex gap-2"><Calendar className="w-4 h-4 text-gray-500" />Installed {fmtDate(m.installDate)}</p>}
        {m.status === 'pending-install' && !m.installDate && <p className="flex gap-2"><Clock className="w-4 h-4 text-gray-500" />Install date coming soon</p>}
        {m.stats?.lastRestocked && <p className="flex gap-2"><Package className="w-4 h-4 text-gray-500" />Last restocked {fmtDate(m.stats.lastRestocked)}</p>}
        {end && <p className="flex gap-2"><FileText className="w-4 h-4 text-gray-500" />Agreement through {fmtDate(end)}</p>}
        {(m.contractPath || m.contractPdfUrl) && <FileLink kind="machine" id={m.id} name={`Contract ${m.machineId || ''}`.trim()} className="flex gap-2 text-blue-300"><FileText className="w-4 h-4" />Download current contract</FileLink>}
      </div>
      <div className="flex flex-wrap gap-2 mt-4">
        <Button variant="secondary" onClick={() => onRequest('restock')}><Package className="w-4 h-4" /> Restock</Button>
        <Button variant="secondary" onClick={() => onRequest('issue')}><AlertTriangle className="w-4 h-4" /> Problem</Button>
      </div>
    </Card>
  );
}

function RequestModal({ initial, machines, profile, businessName, onClose, onSent }) {
  const [f, setF] = useState({
    type: initial.type || 'other',
    machineId: initial.machineId || (machines.length === 1 ? machines[0].machineId : ''),
    subject: '',
    message: '',
    urgency: initial.type === 'issue' ? 'normal' : 'normal',
    preferredTime: '',
  });
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const t = REQUEST_TYPES.find((x) => x.id === f.type);
  const placeholders = {
    restock: 'Which items are low or sold out?',
    issue: 'What is happening? e.g. the card reader says declined, item B4 is stuck',
    product: 'What would you like us to stock?',
    refund: 'Who paid, about when, how much, and which item?',
    service: 'What do you need and when works best?',
    other: 'How can we help?',
  };
  const send = async () => {
    if (f.message.trim().length < 5) { setError('Please add a few details so we can help.'); return; }
    setSending(true); setError('');
    try {
      await addDoc(collection(db, 'clientRequests'), {
        type: f.type,
        subject: f.subject.trim() || t.short,
        message: f.message.trim(),
        machineId: f.machineId || null,
        urgency: f.urgency,
        preferredTime: f.preferredTime.trim(),
        status: 'new',
        userId: profile.uid,
        userName: `${profile.firstName || ''} ${profile.lastName || ''}`.trim(),
        userEmail: profile.email,
        userPhone: profile.phone || '',
        businessId: profile.businessId || '',
        businessName: businessName || '',
        createdAt: serverTimestamp(),
      });
      onSent();
    } catch (e) { setError(friendlyError(e)); } finally { setSending(false); }
  };
  return (
    <Modal title={t.label} subtitle="InnoVend gets this right away by email." onClose={onClose}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={send} loading={sending} data-testid="send-request">Send request</Button></>}>
      <div className="space-y-4">
        <Field label="Type">
          <Select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>
            {REQUEST_TYPES.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
          </Select>
        </Field>
        {machines.length > 0 && (
          <Field label="Machine">
            <Select value={f.machineId} onChange={(e) => setF({ ...f, machineId: e.target.value })}>
              <option value="">Not about a specific machine</option>
              {machines.map((m) => <option key={m.id} value={m.machineId}>{machineLabel(m)}</option>)}
            </Select>
          </Field>
        )}
        <Field label="Short summary"><Input value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} placeholder={t.short} maxLength={120} /></Field>
        <Field label="Details" required><Textarea rows={4} value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })} placeholder={placeholders[f.type]} maxLength={4000} /></Field>
        {(f.type === 'issue' || f.type === 'refund') && (
          <Field label="How urgent?">
            <div className="grid grid-cols-2 gap-2">
              {[['normal', 'Normal'], ['urgent', 'Urgent (machine down)']].map(([v, l]) => (
                <button key={v} type="button" onClick={() => setF({ ...f, urgency: v })} className={cx('py-2 rounded-lg border text-sm font-semibold', f.urgency === v ? (v === 'urgent' ? 'border-red-400 bg-red-500/15' : 'border-blue-400 bg-blue-500/15') : 'border-gray-600 text-gray-400')}>{l}</button>
              ))}
            </div>
          </Field>
        )}
        {(f.type === 'service' || f.type === 'restock') && (
          <Field label="Best days / times for a visit"><Input value={f.preferredTime} onChange={(e) => setF({ ...f, preferredTime: e.target.value })} placeholder="Weekdays before 10am" /></Field>
        )}
        <ErrorNote>{error}</ErrorNote>
      </div>
    </Modal>
  );
}

function ProfileModal({ profile, onClose, onSaved }) {
  const [f, setF] = useState({ firstName: profile?.firstName || '', lastName: profile?.lastName || '', phone: profile?.phone || '', title: profile?.title || '' });
  const [pw, setPw] = useState({ current: '', next: '', confirm: '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [pwError, setPwError] = useState('');
  const [pwOk, setPwOk] = useState('');
  const save = async () => {
    if (!f.firstName.trim() || !f.lastName.trim()) { setError('Name is required.'); return; }
    if (f.phone && f.phone.length !== 10) { setError('Phone must be 10 digits.'); return; }
    setSaving(true); setError('');
    try {
      await updateDoc(doc(db, 'users', profile.uid), { firstName: f.firstName.trim(), lastName: f.lastName.trim(), phone: f.phone, title: f.title.trim(), updatedAt: serverTimestamp() });
      onSaved('Your info was updated');
    } catch (e) { setError(friendlyError(e)); } finally { setSaving(false); }
  };
  const changePassword = async () => {
    setPwError(''); setPwOk('');
    if (!isStrongPassword(pw.next)) { setPwError(PASSWORD_RULE_TEXT); return; }
    if (pw.next !== pw.confirm) { setPwError('New passwords do not match.'); return; }
    try {
      const cred = EmailAuthProvider.credential(auth.currentUser.email, pw.current);
      await reauthenticateWithCredential(auth.currentUser, cred);
      await updatePassword(auth.currentUser, pw.next);
      setPw({ current: '', next: '', confirm: '' });
      setPwOk('Password changed.');
    } catch (e) {
      setPwError(e.code === 'auth/invalid-credential' || e.code === 'auth/wrong-password' ? 'Your current password is not right.' : friendlyError(e));
    }
  };
  return (
    <Modal title="My info" onClose={onClose} footer={<><Button variant="ghost" onClick={onClose}>Close</Button><Button onClick={save} loading={saving}>Save</Button></>}>
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="First name"><Input value={f.firstName} onChange={(e) => setF({ ...f, firstName: e.target.value })} /></Field>
          <Field label="Last name"><Input value={f.lastName} onChange={(e) => setF({ ...f, lastName: e.target.value })} /></Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Phone"><Input inputMode="numeric" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value.replace(/\D/g, '').slice(0, 10) })} /></Field>
          <Field label="Title"><Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
        </div>
        <Field label="Email" hint="To change your sign in email, contact InnoVend."><Input value={profile?.email || ''} disabled /></Field>
        <ErrorNote>{error}</ErrorNote>
        <div className="pt-4 border-t border-gray-700 space-y-3">
          <p className="font-semibold flex items-center gap-2"><KeyRound className="w-4 h-4" /> Change password</p>
          <Input type="password" placeholder="Current password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} autoComplete="current-password" />
          <Input type="password" placeholder="New password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} autoComplete="new-password" />
          {pw.next && <PasswordChecklist password={pw.next} />}
          <Input type="password" placeholder="Confirm new password" value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} autoComplete="new-password" />
          <Button variant="secondary" onClick={changePassword} disabled={!pw.current || !pw.next}>Change password</Button>
          <ErrorNote>{pwError}</ErrorNote>
          <SuccessNote>{pwOk}</SuccessNote>
        </div>
      </div>
    </Modal>
  );
}

export { Phone };
