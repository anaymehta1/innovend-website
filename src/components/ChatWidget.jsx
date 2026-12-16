// Website live chat. An automatic assistant answers first (functions/chatBot.js, free, rules
// based); Anay can take over from Admin > Live chat at any time, or start a chat with a visitor.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { MessageCircle, Send, X, Bot, User } from 'lucide-react';
import { collection, doc, onSnapshot, orderBy, query } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { functions } from '../services/firebase';
import { db } from '../services/db';
import { getSessionId } from '../services/analytics';
import { getOutreachToken, lookupOutreach } from '../services/outreach';

const sendFn = httpsCallable(functions, 'chatSend');
const CHAT_KEY = 'innovend_chat_id';
const START_QUICK = ['Is it really free?', 'How does it work?', 'Request a machine', 'Talk to a person'];

export default function ChatWidget({ section = 'Home', onRequest }) {
  const [open, setOpen] = useState(false);
  const [chatId, setChatId] = useState(() => { try { return sessionStorage.getItem(CHAT_KEY) || ''; } catch { return ''; } });
  const [messages, setMessages] = useState([]);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [name, setName] = useState('');
  const [unread, setUnread] = useState(0);
  const handled = useRef(new Set());
  const listRef = useRef(null);
  const inputRef = useRef(null);
  const seen = useRef(0);

  useEffect(() => { lookupOutreach().then((r) => r && setName(r.firstName || '')); }, []);

  // Messages of the current chat, live.
  useEffect(() => {
    if (!chatId) return undefined;
    const q = query(collection(db, 'chats', chatId, 'messages'), orderBy('at', 'asc'));
    let first = true;
    return onSnapshot(q, (s) => {
      const list = s.docs.map((d) => ({ id: d.id, ...d.data() }));
      setMessages(list);
      // After a page reload, don't replay actions from earlier messages.
      if (first) { first = false; list.forEach((m) => { if (m.at && m.at.toMillis && Date.now() - m.at.toMillis() > 30000) handled.current.add(m.id); }); }
      // The assistant can open the request form for the visitor.
      list.forEach((m) => {
        if (m.action === 'request' && !handled.current.has(m.id)) {
          handled.current.add(m.id);
          if (list.indexOf(m) === list.length - 1 && onRequest) setTimeout(() => { setOpen(false); onRequest(); }, 900);
        }
      });
    }, () => setError('Chat connection lost. Please refresh the page.'));
  }, [chatId, onRequest]);

  // Anay can start a chat with someone who is on the site.
  useEffect(() => {
    let sessionId;
    try { sessionId = getSessionId(); } catch { return undefined; }
    return onSnapshot(doc(db, 'chatInvites', sessionId), (d) => {
      const invite = d.exists() ? d.data() : null;
      if (invite && invite.chatId && invite.chatId !== chatId) {
        try { sessionStorage.setItem(CHAT_KEY, invite.chatId); } catch { /* ignore */ }
        setChatId(invite.chatId);
        setOpen(true);
      }
    }, () => {});
  }, [chatId]);

  // Unread badge while closed.
  useEffect(() => {
    const fromUs = messages.filter((m) => m.from !== 'visitor').length;
    if (open) { seen.current = fromUs; setUnread(0); } else setUnread(Math.max(0, fromUs - seen.current));
  }, [messages, open]);

  useEffect(() => {
    if (open && listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [open, messages, sending]);

  useEffect(() => { if (open) setTimeout(() => inputRef.current?.focus(), 50); }, [open]);

  const send = useCallback(async (raw) => {
    const body = String(raw || '').trim().slice(0, 1000);
    if (!body || sending) return;
    setSending(true); setError(''); setText('');
    try {
      const res = await sendFn({
        chatId: chatId || undefined, sessionId: getSessionId(), text: body,
        page: window.location.pathname, section, outreachToken: getOutreachToken() || undefined,
      });
      const id = res.data && res.data.chatId;
      if (id && id !== chatId) { try { sessionStorage.setItem(CHAT_KEY, id); } catch { /* ignore */ } setChatId(id); }
    } catch (e) {
      if (e && e.code === 'functions/not-found') { try { sessionStorage.removeItem(CHAT_KEY); } catch { /* ignore */ } setChatId(''); }
      setError((e && e.message && !/internal/i.test(e.message)) ? e.message : 'Message not sent. Please try again, or email hello@innovend.net.');
      setText(body);
    } finally { setSending(false); }
  }, [chatId, section, sending]);

  const lastBot = [...messages].reverse().find((m) => m.from !== 'visitor');
  const quick = messages.length === 0 ? START_QUICK : (lastBot && lastBot.from === 'bot' && messages[messages.length - 1] === lastBot ? lastBot.quick || [] : []);
  const anayHere = messages.some((m) => m.from === 'admin');

  return (
    <>
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="fixed bottom-6 right-6 z-40 flex items-center gap-2 rounded-full bg-cyan-400 px-5 py-3.5 font-semibold text-slate-950 shadow-xl shadow-cyan-500/20 transition hover:bg-cyan-300 focus:outline-none focus:ring-2 focus:ring-cyan-200"
          aria-label={unread ? `Open chat, ${unread} new message${unread > 1 ? 's' : ''}` : 'Open chat'}
        >
          <MessageCircle className="h-5 w-5" />
          <span className="hidden sm:inline">Questions? Chat</span>
          {unread > 0 && <span className="ml-1 rounded-full bg-rose-500 px-2 py-0.5 text-xs font-bold text-white">{unread}</span>}
        </button>
      )}

      {open && (
        <section
          role="dialog"
          aria-label="Chat with InnoVend"
          className="fixed inset-x-0 bottom-0 z-[60] flex h-[85vh] flex-col overflow-hidden border border-white/10 bg-slate-900 shadow-2xl sm:inset-x-auto sm:bottom-6 sm:right-6 sm:h-[560px] sm:w-[380px] sm:rounded-2xl"
        >
          <header className="flex items-center justify-between bg-gradient-to-r from-blue-600 to-cyan-500 px-4 py-3">
            <div>
              <p className="font-semibold text-white">InnoVend</p>
              <p className="text-xs text-white/85">{anayHere ? 'You are chatting with the InnoVend team' : 'Instant answers, and our team is a tap away'}</p>
            </div>
            <button type="button" onClick={() => setOpen(false)} className="rounded-full p-1.5 text-white hover:bg-white/15" aria-label="Close chat">
              <X className="h-5 w-5" />
            </button>
          </header>

          <div ref={listRef} className="flex-1 space-y-3 overflow-y-auto px-4 py-4" aria-live="polite">
            <Bubble from="bot" text={`Hi${name ? ` ${name}` : ''}! I'm InnoVend's automated assistant. Ask me anything about getting a free vending machine at your location, or tap "Talk to a person" to reach our team.`} />
            {messages.map((m) => <Bubble key={m.id} from={m.from} text={m.text} />)}
            {sending && <p className="text-xs text-slate-400">Sending...</p>}
          </div>

          {quick.length > 0 && (
            <div className="flex flex-wrap gap-2 border-t border-white/5 px-4 py-2">
              {quick.map((q) => (
                <button key={q} type="button" disabled={sending} onClick={() => send(q)}
                  className="rounded-full border border-cyan-400/50 px-3 py-1.5 text-xs font-medium text-cyan-200 hover:bg-cyan-400/10 disabled:opacity-50">
                  {q}
                </button>
              ))}
            </div>
          )}

          {error && <p className="px-4 pb-1 text-xs text-rose-300" role="alert">{error}</p>}
          <form className="flex items-end gap-2 border-t border-white/10 p-3" onSubmit={(e) => { e.preventDefault(); send(text); }}>
            <label htmlFor="chat-input" className="sr-only">Message</label>
            <textarea
              id="chat-input" ref={inputRef} rows={1} value={text} maxLength={1000}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(text); } }}
              placeholder="Type your question..."
              className="max-h-28 flex-1 resize-none rounded-xl border border-white/10 bg-slate-800 px-3 py-2.5 text-sm text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
            />
            <button type="submit" disabled={sending || !text.trim()} aria-label="Send"
              className="rounded-xl bg-cyan-400 p-2.5 text-slate-950 hover:bg-cyan-300 disabled:cursor-not-allowed disabled:bg-slate-700 disabled:text-slate-400">
              <Send className="h-5 w-5" />
            </button>
          </form>
          <p className="px-4 pb-2 text-[11px] text-slate-500">Chats are saved so we can follow up. See our privacy policy.</p>
        </section>
      )}
    </>
  );
}

function Bubble({ from, text }) {
  if (from === 'system') return <p className="text-center text-xs text-slate-400">{text}</p>;
  const mine = from === 'visitor';
  return (
    <div className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
      <div className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${mine ? 'rounded-br-sm bg-cyan-400 text-slate-950' : 'rounded-bl-sm bg-slate-800 text-slate-100'}`}>
        {!mine && (
          <p className="mb-0.5 flex items-center gap-1 text-[11px] font-semibold text-cyan-300">
            {from === 'admin' ? <User className="h-3 w-3" /> : <Bot className="h-3 w-3" />}
            {from === 'admin' ? 'InnoVend team' : 'Assistant (automated)'}
          </p>
        )}
        <p className="whitespace-pre-wrap break-words">{text}</p>
      </div>
    </div>
  );
}
