// Admin > Live chat: who is on the site right now, website chats (assistant first, Anay can
// take over any time), starting a chat with a visitor, and phone alert settings.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  addDoc, collection, doc, getDoc, limit, onSnapshot, orderBy, query, serverTimestamp, setDoc, updateDoc, writeBatch,
} from 'firebase/firestore';
import { Bot, Bell, MessageSquare, Send, User, Eye, Copy, RefreshCw } from 'lucide-react';
import { db } from '../services/firebase';
import { takePendingChatTarget, visitorLabel } from './outreachShared';
import { Badge, Button, Card, Empty, ErrorNote, Input, SuccessNote, Textarea, copyText, cx, timeAgo, toDate, friendlyError } from './ui';

const LIVE_MS = 2 * 60 * 1000;
const isLive = (v) => { const t = toDate(v && v.lastSeen); return !!t && Date.now() - t.getTime() < LIVE_MS; };


const STATUS = {
  bot: { label: 'Assistant answering', color: 'gray' },
  waiting: { label: 'Wants you', color: 'red' },
  human: { label: 'You are answering', color: 'green' },
  closed: { label: 'Closed', color: 'gray' },
};


function useLive(path, build) {
  const [items, setItems] = useState([]);
  const [error, setError] = useState('');
  useEffect(() => onSnapshot(build(collection(db, path)), (s) => { setItems(s.docs.map((d) => ({ id: d.id, ...d.data() }))); setError(''); }, (e) => setError(friendlyError(e))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [path]);
  return [items, error];
}

const randomTopic = () => {
  const a = new Uint8Array(12);
  crypto.getRandomValues(a);
  return `innovend-${Array.from(a, (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 18)}`;
};

export default function LiveChatTab({ me }) {
  const [viewers] = useLive('liveViewers', (c) => query(c, orderBy('lastSeen', 'desc'), limit(100)));
  const [tagged] = useLive('outreachVisitors', (c) => query(c, orderBy('lastSeen', 'desc'), limit(100)));
  const [chats, chatsError] = useLive('chats', (c) => query(c, orderBy('lastMessageAt', 'desc'), limit(100)));
  const [selected, setSelected] = useState(null); // chat id
  const [draftTarget, setDraftTarget] = useState(takePendingChatTarget);
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 20000); return () => clearInterval(t); }, []);

  const taggedBySession = useMemo(() => Object.fromEntries(tagged.map((v) => [v.sessionId || v.id, v])), [tagged]);
  const viewerBySession = useMemo(() => Object.fromEntries(viewers.map((v) => [v.sessionId || v.id, v])), [viewers]);

  // Everyone on the site now: live viewers, plus tagged outreach visitors (who may have declined analytics).
  const online = useMemo(() => {
    const map = new Map();
    viewers.filter(isLive).forEach((v) => map.set(v.sessionId || v.id, { ...v, sessionId: v.sessionId || v.id }));
    tagged.filter(isLive).forEach((v) => { const id = v.sessionId || v.id; map.set(id, { ...(map.get(id) || {}), ...v, sessionId: id }); });
    return [...map.values()].sort((a, b) => (b.business ? 1 : 0) - (a.business ? 1 : 0));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewers, tagged, tick]);

  const chatBySession = useMemo(() => {
    const m = {};
    chats.forEach((c) => { if (c.status !== 'closed' && !m[c.sessionId]) m[c.sessionId] = c; });
    return m;
  }, [chats]);

  useEffect(() => {
    if (!selected && !draftTarget && chats.length) {
      const first = chats.find((c) => c.status === 'waiting') || chats.find((c) => c.status !== 'closed');
      if (first) setSelected(first.id);
    }
  }, [chats, selected, draftTarget]);

  const openFor = (v) => {
    const existing = chatBySession[v.sessionId];
    if (existing) { setDraftTarget(null); setSelected(existing.id); } else { setSelected(null); setDraftTarget(v); }
  };

  const current = chats.find((c) => c.id === selected) || null;
  const waiting = chats.filter((c) => c.status === 'waiting').length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold">Live chat</h2>
          <p className="text-sm text-gray-400">The assistant answers first and asks for you when it cannot help. Type here to take over at any time.</p>
        </div>
        {waiting > 0 && <Badge color="red">{waiting} waiting for you</Badge>}
      </div>
      <ErrorNote>{chatsError}</ErrorNote>

      <div className="grid gap-4 lg:grid-cols-[300px_1fr]">
        <div className="space-y-4">
          <Card className="p-3">
            <p className="mb-2 flex items-center gap-2 text-sm font-semibold"><Eye className="h-4 w-4 text-green-400" /> On the site now ({online.length})</p>
            {online.length === 0 && <p className="text-sm text-gray-500">Nobody right now.</p>}
            <ul className="max-h-72 space-y-1 overflow-y-auto">
              {online.map((v) => (
                <li key={v.sessionId}>
                  <button type="button" onClick={() => openFor(v)} className="w-full rounded-lg px-2 py-1.5 text-left hover:bg-slate-700/60">
                    <span className={cx('block truncate text-sm', v.business ? 'font-semibold text-cyan-200' : 'text-gray-200')}>
                      {v.business ? `${visitorLabel(v)} is on the website` : `Visitor ${v.sessionId.slice(-4)}${v.city ? ` (${v.city}${v.region ? `, ${v.region}` : ''})` : ''}`}
                    </span>
                    <span className="block truncate text-xs text-gray-500">{v.section || v.page} · {chatBySession[v.sessionId] ? 'in a chat' : 'tap to message'}</span>
                  </button>
                </li>
              ))}
            </ul>
          </Card>

          <Card className="p-3">
            <p className="mb-2 flex items-center gap-2 text-sm font-semibold"><MessageSquare className="h-4 w-4 text-cyan-300" /> Chats</p>
            {chats.length === 0 && <p className="text-sm text-gray-500">No chats yet.</p>}
            <ul className="max-h-[420px] space-y-1 overflow-y-auto">
              {chats.map((c) => {
                const live = isLive(viewerBySession[c.sessionId]) || isLive(taggedBySession[c.sessionId]);
                return (
                  <li key={c.id}>
                    <button type="button" onClick={() => { setDraftTarget(null); setSelected(c.id); }}
                      className={cx('w-full rounded-lg px-2 py-2 text-left hover:bg-slate-700/60', selected === c.id && 'bg-slate-700/80')}>
                      <span className="flex items-center justify-between gap-2">
                        <span className="flex min-w-0 items-center gap-1.5 truncate text-sm font-semibold">
                          {live && <span className="h-2 w-2 shrink-0 rounded-full bg-green-400" title="On the site now" />}
                          <span className="truncate">{visitorLabel(c)}</span>
                        </span>
                        {c.adminUnread > 0 && <span className="rounded-full bg-rose-500 px-1.5 text-xs font-bold">{c.adminUnread}</span>}
                      </span>
                      <span className="block truncate text-xs text-gray-400">{c.lastFrom === 'visitor' ? '' : 'Reply: '}{c.lastText}</span>
                      <span className="mt-1 flex items-center gap-2 text-[11px] text-gray-500">
                        <Badge color={(STATUS[c.status] || STATUS.bot).color}>{(STATUS[c.status] || STATUS.bot).label}</Badge>
                        {timeAgo(c.lastMessageAt)}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </Card>

          <AlertSettings />
        </div>

        <Card className="flex min-h-[520px] flex-col">
          {draftTarget ? (
            <NewChat target={draftTarget} me={me} onStarted={(id) => { setDraftTarget(null); setSelected(id); }} onCancel={() => setDraftTarget(null)} />
          ) : current ? (
            <Conversation chat={current} me={me} presence={taggedBySession[current.sessionId] || viewerBySession[current.sessionId]} />
          ) : (
            <Empty icon={MessageSquare} title="Pick a chat or a visitor" text="When someone chats on the website it shows up here, and you get an email and a phone alert." />
          )}
        </Card>
      </div>
    </div>
  );
}

function PresenceLine({ chat, presence }) {
  const live = isLive(presence);
  const where = (live && presence && (presence.section || presence.page)) || chat.section || chat.page || 'unknown page';
  return (
    <p className="text-xs text-gray-400">
      {live ? <span className="text-green-400">On the site now</span> : <span>Left the site{presence ? ` ${timeAgo(presence.lastSeen)}` : ''}</span>}
      {' · '}{live ? 'Viewing' : 'Last seen on'}: <span className="text-gray-200">{where}</span>
    </p>
  );
}

function Conversation({ chat, me, presence }) {
  const [messages, setMessages] = useState([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const listRef = useRef(null);

  useEffect(() => onSnapshot(query(collection(db, 'chats', chat.id, 'messages'), orderBy('at', 'asc')),
    (s) => setMessages(s.docs.map((d) => ({ id: d.id, ...d.data() }))), (e) => setError(friendlyError(e))), [chat.id]);
  useEffect(() => { if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight; }, [messages]);
  useEffect(() => { if (chat.adminUnread) updateDoc(doc(db, 'chats', chat.id), { adminUnread: 0 }).catch(() => {}); }, [chat.id, chat.adminUnread]);

  const setStatus = async (status, note) => {
    setBusy(true); setError('');
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'chats', chat.id), { status });
      if (note) batch.set(doc(collection(db, 'chats', chat.id, 'messages')), { from: 'system', text: note, at: serverTimestamp() });
      await batch.commit();
    } catch (e) { setError(friendlyError(e)); } finally { setBusy(false); }
  };

  const send = async (e) => {
    e && e.preventDefault();
    const body = text.trim();
    if (!body) return;
    setBusy(true); setError('');
    try {
      const batch = writeBatch(db);
      const ref = doc(db, 'chats', chat.id);
      if (chat.status !== 'human') batch.set(doc(collection(ref, 'messages')), { from: 'system', text: 'Someone from the InnoVend team joined the chat.', at: serverTimestamp() });
      batch.set(doc(collection(ref, 'messages')), { from: 'admin', text: body.slice(0, 2000), at: serverTimestamp(), by: me?.uid || null });
      batch.update(ref, { status: 'human', lastMessageAt: serverTimestamp(), lastFrom: 'admin', lastText: body.slice(0, 200), adminUnread: 0 });
      await batch.commit();
      setText('');
    } catch (err) { setError(friendlyError(err)); } finally { setBusy(false); }
  };

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-gray-700 p-4">
        <div className="min-w-0">
          <p className="truncate font-semibold">{visitorLabel(chat)}</p>
          <PresenceLine chat={chat} presence={presence} />
          {(chat.visitorEmail || chat.visitorPhone) && <p className="text-xs text-cyan-300">Left: {[chat.visitorEmail, chat.visitorPhone].filter(Boolean).join(' · ')}</p>}
          <p className="text-[11px] text-gray-500">Started {timeAgo(chat.createdAt)}{chat.startedBy === 'admin' ? ' by you' : ''}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Badge color={(STATUS[chat.status] || STATUS.bot).color}>{(STATUS[chat.status] || STATUS.bot).label}</Badge>
          {chat.status !== 'bot' && chat.status !== 'closed' && (
            <Button variant="secondary" className="px-3 py-1.5 text-xs" disabled={busy} onClick={() => setStatus('bot', 'Our team stepped away. The assistant will answer, and the team will see every message.')}>
              <Bot className="h-3.5 w-3.5" /> Let the assistant answer
            </Button>
          )}
          {chat.status !== 'closed'
            ? <Button variant="ghost" className="px-3 py-1.5 text-xs" disabled={busy} onClick={() => setStatus('closed')}>Close</Button>
            : <Button variant="ghost" className="px-3 py-1.5 text-xs" disabled={busy} onClick={() => setStatus('human')}>Reopen</Button>}
        </div>
      </div>
      <div ref={listRef} className="flex-1 space-y-2 overflow-y-auto p-4" style={{ maxHeight: 460 }}>
        {messages.map((m) => (m.from === 'system'
          ? <p key={m.id} className="text-center text-xs text-gray-500">{m.text}</p>
          : (
            <div key={m.id} className={cx('flex', m.from === 'visitor' ? 'justify-start' : 'justify-end')}>
              <div className={cx('max-w-[80%] rounded-2xl px-3 py-2 text-sm', m.from === 'visitor' ? 'bg-slate-700 text-white' : m.from === 'admin' ? 'bg-blue-600 text-white' : 'bg-slate-900 text-gray-300 border border-gray-700')}>
                <p className="mb-0.5 flex items-center gap-1 text-[11px] opacity-75">
                  {m.from === 'visitor' ? <User className="h-3 w-3" /> : m.from === 'bot' ? <Bot className="h-3 w-3" /> : null}
                  {m.from === 'visitor' ? 'Visitor' : m.from === 'bot' ? 'Assistant' : 'You'} · {timeAgo(m.at)}
                </p>
                <p className="whitespace-pre-wrap break-words">{m.text}</p>
              </div>
            </div>
          )))}
      </div>
      <ErrorNote>{error}</ErrorNote>
      <form onSubmit={send} className="flex items-end gap-2 border-t border-gray-700 p-3">
        <Textarea rows={2} value={text} maxLength={2000} placeholder={chat.status === 'human' ? 'Reply...' : 'Type to take over from the assistant...'}
          onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) send(e); }} />
        <Button type="submit" loading={busy} disabled={!text.trim()}><Send className="h-4 w-4" /></Button>
      </form>
    </>
  );
}

function NewChat({ target, me, onStarted, onCancel }) {
  const first = target.contactName ? ` ${String(target.contactName).split(/\s+/)[0]}` : '';
  const [text, setText] = useState(`Hi${first}! I'm with the InnoVend team. I saw you're checking out the site. Happy to answer any questions about getting a free machine${target.business ? ` at ${target.business}` : ''}.`);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const start = async () => {
    setBusy(true); setError('');
    try {
      const ref = doc(collection(db, 'chats'));
      const body = text.trim().slice(0, 2000);
      await setDoc(ref, {
        sessionId: target.sessionId, status: 'human', startedBy: 'admin', createdAt: serverTimestamp(), lastMessageAt: serverTimestamp(),
        lastFrom: 'admin', lastText: body.slice(0, 200), adminUnread: 0, visitorMessages: 0, misses: 0,
        page: target.page || '', section: target.section || '',
        ...(target.token ? { outreachToken: target.token, business: target.business || '', contactName: target.contactName || '' } : {}),
      });
      await addDoc(collection(ref, 'messages'), { from: 'admin', text: body, at: serverTimestamp(), by: me?.uid || null });
      await setDoc(doc(db, 'chatInvites', target.sessionId), { chatId: ref.id, at: serverTimestamp() });
      onStarted(ref.id);
    } catch (e) { setError(friendlyError(e)); setBusy(false); }
  };
  return (
    <div className="space-y-3 p-4">
      <p className="font-semibold">Message {visitorLabel(target)}</p>
      <p className="text-xs text-gray-400">Viewing: {target.section || target.page}. The chat window opens on their screen with your message.</p>
      <Textarea rows={4} value={text} maxLength={2000} onChange={(e) => setText(e.target.value)} />
      <ErrorNote>{error}</ErrorNote>
      <div className="flex gap-2">
        <Button onClick={start} loading={busy} disabled={!text.trim()}><Send className="h-4 w-4" /> Send</Button>
        <Button variant="ghost" onClick={onCancel}>Cancel</Button>
      </div>
    </div>
  );
}

function AlertSettings() {
  const [topic, setTopic] = useState('');
  const [saved, setSaved] = useState('');
  const [error, setError] = useState('');
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    getDoc(doc(db, 'settings', 'notifications')).then((d) => { setTopic((d.exists() && d.data().ntfyTopic) || ''); setLoaded(true); })
      .catch((e) => { setError(friendlyError(e)); setLoaded(true); });
  }, []);
  const save = async (value) => {
    setError(''); setSaved('');
    try {
      await setDoc(doc(db, 'settings', 'notifications'), { ntfyTopic: value }, { merge: true });
      setTopic(value);
      setSaved(value ? 'Saved. Phone alerts are on.' : 'Phone alerts are off.');
    } catch (e) { setError(friendlyError(e)); }
  };
  return (
    <Card className="p-3 text-sm">
      <p className="mb-1 flex items-center gap-2 font-semibold"><Bell className="h-4 w-4 text-yellow-300" /> Phone alerts</p>
      <p className="text-xs text-gray-400">Free push alerts through the ntfy app (iPhone and Android) when a chat starts, a visitor asks for you, or an outreach contact clicks "I'm interested". Emails go to the addresses in Settings.</p>
      {loaded && (topic ? (
        <div className="mt-2 space-y-2">
          <p className="text-xs">1. Install <span className="font-semibold">ntfy</span> from the App Store. 2. Tap +, subscribe to this topic. 3. Allow notifications.</p>
          <div className="flex gap-2">
            <Input readOnly value={topic} className="py-1.5 text-xs" />
            <Button variant="secondary" className="px-2.5" title="Copy" onClick={() => copyText(topic)}><Copy className="h-4 w-4" /></Button>
          </div>
          <p className="text-[11px] text-gray-500">Keep the topic private: anyone with it can read the alerts.</p>
          <div className="flex gap-2">
            <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => save(randomTopic())}><RefreshCw className="h-3.5 w-3.5" /> New topic</Button>
            <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => save('')}>Turn off</Button>
          </div>
        </div>
      ) : (
        <Button className="mt-2 w-full" onClick={() => save(randomTopic())}>Turn on phone alerts</Button>
      ))}
      <SuccessNote>{saved}</SuccessNote>
      <ErrorNote>{error}</ErrorNote>
    </Card>
  );
}
