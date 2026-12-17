// Admin: refund requests from the public refund form (machine sign QR codes, footer link).
import React, { useEffect, useState } from 'react';
import { collection, doc, limit, onSnapshot, orderBy, query, serverTimestamp, updateDoc } from 'firebase/firestore';
import { getBlob, ref as storageRef } from 'firebase/storage';
import { Receipt, Image as ImageIcon } from 'lucide-react';
import { db } from '../services/db';
import { storage } from '../services/storage';
import { Badge, Button, Card, Empty, ErrorNote, Field, Modal, Select, SuccessNote, Textarea, cx, exportCsv, fmtDate, fmtPhone, friendlyError, timeAgo } from './ui';

const PROBLEMS = {
  'no-vend': 'Nothing came out', 'double-charge': 'Charged twice', 'wrong-item': 'Wrong item',
  stuck: 'Item stuck', 'bad-item': 'Damaged or expired', other: 'Other',
};
const PAYMENTS = { card: 'Card', 'apple-pay': 'Apple Pay', 'google-pay': 'Google Pay', cash: 'Cash' };
const STATUSES = [['new', 'New', 'blue'], ['reviewing', 'Reviewing', 'yellow'], ['refunded', 'Refunded', 'green'], ['denied', 'Denied', 'red'], ['spam', 'Spam', 'gray']];
const when = (v) => {
  const d = new Date(String(v || ''));
  return Number.isNaN(d.getTime()) ? String(v || '') : d.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
};
const CSV_COLUMNS = [
  ['Reference', (r) => r.code || r.id.slice(0, 6).toUpperCase()], ['Status', (r) => r.status], ['Sent', (r) => fmtDate(r.submittedAt, true)],
  ['Purchased', (r) => when(r.purchasedAt)], ['Location', (r) => r.location], ['Machine ID', (r) => r.machineId], ['Item', (r) => r.item],
  ['Amount', (r) => r.amount], ['Paid with', (r) => PAYMENTS[r.payment] || r.payment], ['Card last 4', (r) => r.cardLast4],
  ['Problem', (r) => PROBLEMS[r.problem] || r.problem], ['Name', (r) => r.name], ['Email', (r) => r.email], ['Phone', (r) => r.phone],
  ['Details', (r) => r.details], ['Photos', (r) => r.photoCount], ['Note', (r) => r.adminNote],
].map(([label, get]) => ({ label, get }));
const statusOf = (s) => STATUSES.find(([v]) => v === s) || STATUSES[0];

function Photos({ id, count }) {
  const [urls, setUrls] = useState([]);
  const [err, setErr] = useState('');
  useEffect(() => {
    let live = true; const made = [];
    (async () => {
      const out = [];
      for (let i = 1; i <= count; i++) {
        try { const u = URL.createObjectURL(await getBlob(storageRef(storage, `refunds/${id}/${i}.jpg`))); made.push(u); out.push(u); } catch { /* not uploaded */ }
      }
      if (!live) return;
      setUrls(out);
      if (out.length < count) setErr(`${count - out.length} of ${count} photos did not upload. The customer was asked to email them.`);
    })();
    return () => { live = false; made.forEach((u) => URL.revokeObjectURL(u)); };
  }, [id, count]);
  if (!count) return <p className="text-sm text-gray-500">No photos.</p>;
  return (
    <div>
      <div className="flex flex-wrap gap-3">
        {urls.map((u, i) => <a key={u} href={u} target="_blank" rel="noreferrer"><img src={u} alt={`Photo ${i + 1}`} className="h-28 w-28 rounded-lg object-cover" /></a>)}
        {!urls.length && !err && <p className="text-sm text-gray-500">Loading photos...</p>}
      </div>
      {err && <p className="mt-2 text-xs text-amber-300">{err}</p>}
    </div>
  );
}

function RefundModal({ r, onClose }) {
  const [status, setStatus] = useState(r.status || 'new');
  const [note, setNote] = useState(r.adminNote || '');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const save = async () => {
    setSaving(true); setError(''); setMsg('');
    try {
      await updateDoc(doc(db, 'refundRequests', r.id), { status, adminNote: note.trim().slice(0, 2000), updatedAt: serverTimestamp() });
      setMsg('Saved.');
    } catch (e) { setError(friendlyError(e)); } finally { setSaving(false); }
  };
  const rows = [
    ['What happened', PROBLEMS[r.problem] || r.problem], ['Item', r.item], ['Amount', `$${r.amount}`], ['When', when(r.purchasedAt)],
    ['Paid with', `${PAYMENTS[r.payment] || r.payment}${r.cardLast4 ? ` ending ${r.cardLast4}` : ''}`], ['Location', r.location], ['Machine ID', r.machineId],
    ['Name', r.name], ['Email', r.email], ['Phone', fmtPhone(r.phone)], ['Sent', fmtDate(r.submittedAt, true)], ['CAPTCHA', r.captchaVerified === false ? 'Failed' : r.captchaVerified ? 'Passed' : 'Checking'],
  ];
  return (
    <Modal title={`Refund ${r.code || r.id.slice(0, 6).toUpperCase()}`} subtitle={`$${r.amount} · ${r.location}`} onClose={onClose} wide
      footer={<><Button variant="secondary" onClick={onClose}>Close</Button><Button onClick={save} loading={saving}>Save</Button></>}>
      <div className="space-y-5">
        <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
          {rows.filter(([, v]) => v).map(([k, v]) => <div key={k}><dt className="text-gray-500">{k}</dt><dd className="break-words">{v}</dd></div>)}
        </dl>
        {r.details && <div><p className="text-sm text-gray-500">Details</p><p className="whitespace-pre-wrap text-sm">{r.details}</p></div>}
        <div><p className="mb-2 text-sm text-gray-500">Photos</p><Photos id={r.id} count={r.photoCount || 0} /></div>
        <Field label="Status">
          <Select value={status} onChange={(e) => setStatus(e.target.value)}>{STATUSES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>
        </Field>
        <Field label="Private note (only admins see this)"><Textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Refunded $2.25 to card ending 1234 on 6/2" /></Field>
        <p className="text-xs text-gray-500">Saving does not email the customer. Reply to them from hello@innovend.net{r.email ? ` (${r.email})` : ''}.</p>
        {error && <ErrorNote>{error}</ErrorNote>}
        {msg && <SuccessNote>{msg}</SuccessNote>}
      </div>
    </Modal>
  );
}

export default function RefundsTab() {
  const [items, setItems] = useState(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('open');
  const [openId, setOpenId] = useState(null);
  useEffect(() => onSnapshot(query(collection(db, 'refundRequests'), orderBy('submittedAt', 'desc'), limit(500)),
    (s) => { setItems(s.docs.map((d) => ({ id: d.id, ...d.data() }))); setError(''); }, (e) => setError(friendlyError(e))), []);
  const list = (items || []).filter((r) => filter === 'all' || (filter === 'open' ? ['new', 'reviewing'].includes(r.status || 'new') : (r.status || 'new') === filter));
  const open = (items || []).find((r) => r.id === openId);
  const owed = (items || []).filter((r) => ['new', 'reviewing'].includes(r.status)).reduce((t, r) => t + (Number(r.amount) || 0), 0);
  return (
    <div>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-bold">Refunds</h2>
          <p className="text-sm text-gray-400">From the refund form (machine sign QR codes and the website footer). Open: ${owed.toFixed(2)}</p>
        </div>
        <div className="flex gap-2">
          <Select value={filter} onChange={(e) => setFilter(e.target.value)} className="!w-auto !py-2 text-sm">
            <option value="open">Open</option>{STATUSES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}<option value="all">All</option>
          </Select>
          <Button variant="secondary" onClick={() => exportCsv(list, 'refunds', CSV_COLUMNS)}>Export CSV</Button>
        </div>
      </div>
      {error && <ErrorNote>{error}</ErrorNote>}
      <Card>
        {items === null && !error && <p className="p-6 text-sm text-gray-400">Loading...</p>}
        {items !== null && list.length === 0 && <Empty icon={Receipt} title="No refund requests" text="Requests from the refund form land here and in your email." />}
        {list.map((r) => {
          const [, label, color] = statusOf(r.status);
          return (
            <button key={r.id} type="button" onClick={() => setOpenId(r.id)} className="flex w-full flex-col gap-2 border-b border-slate-700/50 p-4 text-left last:border-0 hover:bg-slate-700/30 sm:flex-row sm:items-center sm:gap-4">
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">${r.amount} · {r.item} <span className="font-normal text-gray-400">({PROBLEMS[r.problem] || r.problem})</span></p>
                <p className="truncate text-xs text-gray-500">{r.code || r.id.slice(0, 6).toUpperCase()} · {r.location}{r.machineId ? ` · ${r.machineId}` : ''} · {r.name}</p>
              </div>
              <div className={cx('flex items-center gap-1 text-xs text-gray-500', !r.photoCount && 'invisible')}><ImageIcon className="h-3.5 w-3.5" /> {r.photoCount}</div>
              <div className="text-xs text-gray-500 sm:w-24">{timeAgo(r.submittedAt)}</div>
              <Badge color={color}>{label}</Badge>
            </button>
          );
        })}
      </Card>
      {open && <RefundModal r={open} onClose={() => setOpenId(null)} />}
    </div>
  );
}
