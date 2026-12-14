// Admin > Outreach: every outreach email recipient with opens, site visits, "I'm interested"
// clicks, form requests and unsubscribes, who is on the site right now, and a CSV import.
// Tracking links are explained in functions/outreach.js.
import React, { useEffect, useMemo, useState } from 'react';
import { collection, doc, getDocs, limit, onSnapshot, orderBy, query, writeBatch, serverTimestamp } from 'firebase/firestore';
import { Mail, Eye, MousePointerClick, Globe, FileText, MailX, Upload, Download, MessageSquare, Search } from 'lucide-react';
import { db } from '../services/firebase';
import { Badge, Button, Card, Empty, ErrorNote, Input, Select, SuccessNote, Textarea, cx, exportCsv, fmtDate, timeAgo, toDate, friendlyError } from './ui';
import { outreachLinks, setPendingChatTarget } from './outreachShared';

const SITE = 'https://innovend.net';

const isLive = (v) => { const t = toDate(v && v.lastSeen); return !!t && Date.now() - t.getTime() < 2 * 60 * 1000; };

const EVENT_LABEL = {
  open: 'opened the email',
  interest: 'clicked "I\'m interested"',
  interest_link_hit: 'interest link was opened (could be a link scanner)',
  visit: 'came to the website',
  page: 'is viewing',
  unsubscribe: 'unsubscribed',
};

// Small CSV parser (quoted fields, commas and newlines inside quotes).
function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',' || ch === '\t') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim()));
}

const HEADER_ALIASES = {
  token: 'token', id: 'token', business: 'business', businessname: 'business', facility: 'business', company: 'business',
  contactname: 'contactName', contact: 'contactName', name: 'contactName', email: 'email', category: 'category', type: 'category',
  city: 'city', phone: 'phone', sentat: 'sentAt', sent: 'sentAt', notes: 'notes',
};

const newToken = () => {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const a = new Uint8Array(10);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => abc[b % abc.length]).join('');
};

export default function OutreachTab({ leads, setTab }) {
  const [contacts, setContacts] = useState([]);
  const [visitors, setVisitors] = useState([]);
  const [events, setEvents] = useState([]);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [showImport, setShowImport] = useState(false);
  const [, tick] = useState(0);

  useEffect(() => {
    const onErr = (e) => setError(friendlyError(e));
    const a = onSnapshot(query(collection(db, 'outreachContacts'), limit(3000)), (s) => setContacts(s.docs.map((d) => ({ id: d.id, ...d.data() }))), onErr);
    const b = onSnapshot(query(collection(db, 'outreachVisitors'), orderBy('lastSeen', 'desc'), limit(50)), (s) => setVisitors(s.docs.map((d) => ({ id: d.id, ...d.data() }))), onErr);
    const c = onSnapshot(query(collection(db, 'outreachEvents'), orderBy('at', 'desc'), limit(150)), (s) => setEvents(s.docs.map((d) => ({ id: d.id, ...d.data() }))), onErr);
    const t = setInterval(() => tick((n) => n + 1), 20000);
    return () => { a(); b(); c(); clearInterval(t); };
  }, []);

  const requestsByToken = useMemo(() => {
    const m = {};
    (leads?.items || []).forEach((r) => { if (r.outreachToken) m[r.outreachToken] = r; });
    return m;
  }, [leads]);
  const byToken = useMemo(() => Object.fromEntries(contacts.map((c) => [c.id, c])), [contacts]);
  const liveNow = visitors.filter(isLive);

  const stats = useMemo(() => ({
    total: contacts.length,
    sent: contacts.filter((c) => c.sentAt).length,
    opened: contacts.filter((c) => c.opens > 0).length,
    visited: contacts.filter((c) => c.visits > 0).length,
    interested: contacts.filter((c) => c.interestedAt).length,
    requested: contacts.filter((c) => requestsByToken[c.id]).length,
    unsubscribed: contacts.filter((c) => c.status === 'unsubscribed').length,
  }), [contacts, requestsByToken]);

  const lastActivity = (c) => Math.max(...[c.lastInterestAt, c.lastVisitAt, c.lastOpenAt, c.sentAt, c.importedAt].map((v) => (toDate(v) ? toDate(v).getTime() : 0)));
  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return contacts
      .filter((c) => {
        if (filter === 'opened') return c.opens > 0;
        if (filter === 'visited') return c.visits > 0;
        if (filter === 'interested') return !!c.interestedAt;
        if (filter === 'requested') return !!requestsByToken[c.id];
        if (filter === 'unopened') return c.sentAt && !c.opens && !c.visits && !c.interestedAt;
        if (filter === 'unsubscribed') return c.status === 'unsubscribed';
        return true;
      })
      .filter((c) => !q || `${c.business} ${c.contactName} ${c.email} ${c.category} ${c.city}`.toLowerCase().includes(q))
      .sort((a, b) => lastActivity(b) - lastActivity(a));
  }, [contacts, filter, search, requestsByToken]);

  const message = (v) => {
    setPendingChatTarget({ ...v, sessionId: v.sessionId || v.id });
    setTab('chat');
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold">Outreach</h2>
          <p className="text-sm text-gray-400">Who opened, visited and clicked "I'm interested". Opens are a hint only: Apple Mail preloads images and many inboxes block them.</p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={() => setShowImport((s) => !s)}><Upload className="h-4 w-4" /> Import</Button>
          <Button variant="secondary" onClick={() => exportCsv(contacts.map((c) => ({ ...c, token: c.id, ...outreachLinks(c.id) })), 'outreach-links',
            ['token', 'business', 'contactName', 'email', 'category', 'city', 'site', 'interest', 'pixel', 'unsubscribe', 'status'].map((k) => ({ label: k, get: (r) => r[k] })))}>
            <Download className="h-4 w-4" /> Links CSV
          </Button>
        </div>
      </div>
      <ErrorNote>{error}</ErrorNote>
      {showImport && <ImportBox existing={byToken} onDone={() => setShowImport(false)} />}

      {liveNow.length > 0 && (
        <Card className="border-green-500/40 p-4">
          <p className="mb-2 flex items-center gap-2 font-semibold text-green-300"><span className="h-2.5 w-2.5 animate-pulse rounded-full bg-green-400" /> On the website right now</p>
          <ul className="space-y-2">
            {liveNow.map((v) => (
              <li key={v.id} className="flex flex-wrap items-center justify-between gap-2">
                <span><span className="font-semibold">{v.business || v.contactName}</span>{v.contactName && v.business ? ` (${v.contactName})` : ''} is on the website <span className="text-gray-400">· {v.section}</span></span>
                <Button className="px-3 py-1.5 text-xs" onClick={() => message(v)}><MessageSquare className="h-3.5 w-3.5" /> Message</Button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
        {[
          ['Contacts', stats.total, Mail], ['Sent', stats.sent, Mail], ['Opened', stats.opened, Eye], ['Visited site', stats.visited, Globe],
          ['Interested', stats.interested, MousePointerClick], ['Sent the form', stats.requested, FileText], ['Unsubscribed', stats.unsubscribed, MailX],
        ].map(([label, n, Icon]) => (
          <Card key={label} className="p-3">
            <p className="flex items-center gap-1.5 text-xs text-gray-400"><Icon className="h-3.5 w-3.5" /> {label}</p>
            <p className="text-2xl font-bold">{n}</p>
            {stats.sent > 0 && label !== 'Contacts' && label !== 'Sent' && <p className="text-[11px] text-gray-500">{Math.round((n / stats.sent) * 100)}% of sent</p>}
          </Card>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
        <Card className="overflow-hidden">
          <div className="flex flex-wrap gap-2 border-b border-gray-700 p-3">
            <div className="relative min-w-[180px] flex-1">
              <Search className="absolute left-3 top-3 h-4 w-4 text-gray-500" />
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search business, name, email, city" className="py-2 pl-9" />
            </div>
            <Select value={filter} onChange={(e) => setFilter(e.target.value)} className="w-auto py-2">
              <option value="all">All</option>
              <option value="interested">Interested</option>
              <option value="requested">Sent the form</option>
              <option value="visited">Visited the site</option>
              <option value="opened">Opened</option>
              <option value="unopened">No activity yet</option>
              <option value="unsubscribed">Unsubscribed</option>
            </Select>
          </div>
          {rows.length === 0 ? (
            <Empty icon={Mail} title={contacts.length ? 'No matches' : 'No outreach contacts yet'} text={contacts.length ? '' : 'Import the recipient list (CSV) to start tracking.'} />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-gray-400">
                  <tr><th className="p-3">Business</th><th className="p-3">Activity</th><th className="p-3">Last</th></tr>
                </thead>
                <tbody>
                  {rows.map((c) => {
                    const req = requestsByToken[c.id];
                    return (
                      <tr key={c.id} className="border-t border-gray-800 align-top">
                        <td className="p-3">
                          <p className="font-semibold">{c.business || c.id}</p>
                          <p className="text-xs text-gray-400">{[c.contactName, c.email].filter(Boolean).join(' · ')}</p>
                          <p className="text-xs text-gray-500">{[c.category, c.city].filter(Boolean).join(' · ')}</p>
                        </td>
                        <td className="p-3">
                          <div className="flex flex-wrap gap-1">
                            {c.status === 'unsubscribed' && <Badge color="red">Unsubscribed</Badge>}
                            {req && <Badge color="green">Sent the form</Badge>}
                            {c.interestedAt && <Badge color="green">Interested {fmtDate(c.interestedAt)}</Badge>}
                            {c.visits > 0 && <Badge color="cyan">Visited {c.visits}x{c.lastPage ? ` · ${c.lastPage}` : ''}</Badge>}
                            {c.opens > 0 && <Badge color="blue">Opened {c.opens}x</Badge>}
                            {!c.opens && !c.visits && !c.interestedAt && c.status !== 'unsubscribed' && <Badge>{c.sentAt ? 'No activity yet' : 'Not sent'}</Badge>}
                          </div>
                        </td>
                        <td className={cx('whitespace-nowrap p-3 text-xs text-gray-400')}>{lastActivity(c) ? timeAgo(new Date(lastActivity(c))) : ''}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card className="p-3">
          <p className="mb-2 text-sm font-semibold">Recent activity</p>
          {events.length === 0 && <p className="text-sm text-gray-500">Nothing yet.</p>}
          <ul className="max-h-[560px] space-y-2 overflow-y-auto text-sm">
            {events.filter((e) => e.type !== 'interest_unknown_token').map((e) => {
              const c = byToken[e.token];
              return (
                <li key={e.id} className={cx(e.type === 'interest' && 'text-green-300', e.type === 'interest_link_hit' && 'text-gray-500')}>
                  <span className="font-semibold">{c ? (c.business || c.contactName) : `Unknown link ${e.token}`}</span>{' '}
                  {EVENT_LABEL[e.type] || e.type}{e.section ? ` ${e.type === 'page' ? '' : '· '}${e.section}` : ''}
                  <span className="block text-xs text-gray-500">{timeAgo(e.at)}</span>
                </li>
              );
            })}
          </ul>
        </Card>
      </div>

      <Card className="p-4 text-xs text-gray-400">
        <p className="mb-1 font-semibold text-gray-300">Link format for each recipient (token = 10 letters and digits)</p>
        <p>Open pixel: {SITE}/o/TOKEN.gif · Interested button: {SITE}/i/TOKEN · Website link: {SITE}/?r=TOKEN · Unsubscribe: {SITE}/u/TOKEN</p>
      </Card>
    </div>
  );
}

function ImportBox({ existing, onDone }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState('');

  const run = async () => {
    setBusy(true); setError(''); setResult('');
    try {
      const table = parseCsv(text.trim());
      if (table.length < 2) throw new Error('Paste a header row and at least one contact.');
      const header = table[0].map((h) => HEADER_ALIASES[h.toLowerCase().replace(/[^a-z]/g, '')] || null);
      if (!header.includes('email') || !header.includes('business')) throw new Error('The header needs at least "business" and "email" columns.');
      const dnc = new Set((await getDocs(collection(db, 'doNotContact'))).docs.map((d) => d.id));
      let added = 0; let updated = 0; let skipped = 0;
      const skippedList = [];
      let batch = writeBatch(db); let n = 0;
      for (const r of table.slice(1)) {
        const row = {};
        header.forEach((k, i) => { if (k) row[k] = String(r[i] || '').trim(); });
        const email = (row.email || '').toLowerCase();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { skipped++; skippedList.push(`${row.business || '?'} (bad email)`); continue; }
        if (dnc.has(email)) { skipped++; skippedList.push(`${row.business || email} (unsubscribed before)`); continue; }
        const token = /^[A-Za-z0-9]{8,16}$/.test(row.token || '') ? row.token : newToken();
        const data = {
          business: (row.business || '').slice(0, 120), contactName: (row.contactName || '').slice(0, 80), email: email.slice(0, 200),
          category: (row.category || '').slice(0, 60), city: (row.city || '').slice(0, 80), phone: (row.phone || '').slice(0, 30),
          notes: (row.notes || '').slice(0, 500),
        };
        if (row.sentAt) { const d = new Date(row.sentAt); if (!Number.isNaN(d.getTime())) data.sentAt = d; }
        if (existing[token]) updated++; else { added++; data.importedAt = serverTimestamp(); data.status = 'new'; data.opens = 0; data.visits = 0; }
        batch.set(doc(db, 'outreachContacts', token), data, { merge: true });
        if (++n % 400 === 0) { await batch.commit(); batch = writeBatch(db); }
      }
      await batch.commit();
      setResult(`${added} added, ${updated} updated, ${skipped} skipped${skippedList.length ? `: ${skippedList.slice(0, 10).join(', ')}${skippedList.length > 10 ? '...' : ''}` : ''}.`);
      setText('');
    } catch (e) { setError(e.message || friendlyError(e)); } finally { setBusy(false); }
  };

  return (
    <Card className="space-y-3 p-4">
      <p className="font-semibold">Import recipients</p>
      <p className="text-xs text-gray-400">Paste CSV with a header row: <code>token,business,contactName,email,category,city,phone,sentAt</code>. Only business and email are required. Rows without a token get a new one (use "Links CSV" to get the links). Anyone who unsubscribed before is skipped.</p>
      <Textarea rows={6} value={text} onChange={(e) => setText(e.target.value)} placeholder={'token,business,contactName,email,category,city\nAb3dE5fG7h,Joe\'s Dealership,Joe Smith,joe@example.com,Car dealership,Rockville'} />
      <ErrorNote>{error}</ErrorNote>
      <SuccessNote>{result}</SuccessNote>
      <div className="flex gap-2">
        <Button onClick={run} loading={busy} disabled={!text.trim()}><Upload className="h-4 w-4" /> Import</Button>
        <Button variant="ghost" onClick={onDone}>Close</Button>
      </div>
    </Card>
  );
}
