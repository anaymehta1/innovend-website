// Outreach tracking and website live chat.
//
// Outreach links (one random 10 character token per recipient, docs in outreachContacts/{token}):
//   https://innovend.net/o/{token}.gif   open pixel (a hint only: Apple Mail preloads images,
//                                         many clients block them)
//   https://innovend.net/i/{token}       "I'm interested" one-click link
//   https://innovend.net/?r={token}      site link: tags the visit so the admin portal shows who it is
//   https://innovend.net/u/{token}       unsubscribe (GET shows a confirm page, POST = one-click)
// /o, /i and /u reach outreachTrack through the firebase.json hosting rewrites.
//
// The /i and /u links land on a page that confirms with JavaScript (outreachAction). Corporate
// link scanners (Outlook Safe Links, Barracuda, Mimecast) open every link in an email before the
// person does; recording interest on the bare GET would report people who never clicked.
//
// Live chat: chats/{chatId} (admin only) + chats/{chatId}/messages (readable by anyone who has
// the random chat id, so the visitor's widget can listen in real time). Visitors write only
// through chatSend. Anay replies from the admin portal with direct Firestore writes.
// The automatic replies come from chatBot.js: rules based, no AI service, no per message cost.
//
// Alerts to Anay: email (Resend, same as the rest of the site) and a phone push notification
// through ntfy.sh (free app, no account) when settings/notifications.ntfyTopic is set.

const functions = require('firebase-functions');
const admin = require('firebase-admin');
const crypto = require('crypto');
const { defineSecret } = require('firebase-functions/params');
const { botReply } = require('./chatBot');

if (!admin.apps.length) admin.initializeApp();
const db = admin.firestore();
const { FieldValue, Timestamp } = require('firebase-admin/firestore');

const RESEND_API_KEY = defineSecret('RESEND_API_KEY');
const withEmail = functions.runWith({ secrets: [RESEND_API_KEY] });
// Shared key for outreachRegister (the Mac send script). Set with
//   firebase functions:secrets:set OUTREACH_REGISTER_KEY --project innovend-980b3
// and kept on the Mac in the keychain item "innovend-outreach-register".
const OUTREACH_REGISTER_KEY = defineSecret('OUTREACH_REGISTER_KEY');
const HttpsError = functions.https.HttpsError;
const SITE_URL = 'https://innovend.net';
const ADMIN_URL = `${SITE_URL}/admin-access-secure-portal`;

const TOKEN_RE = /^[A-Za-z0-9]{8,16}$/;
const SESSION_RE = /^session_[A-Za-z0-9_]{4,70}$/;
const CHAT_ID_RE = /^[A-Za-z0-9_-]{20,40}$/;
const MAX_VISITOR_MESSAGES = 80;
const MAX_MESSAGE_CHARS = 1000;

const PIXEL = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');

const helpers = () => require('./onboarding')._helpers;

function clean(value, max = 500) {
  if (value === undefined || value === null) return '';
  return String(value).trim().slice(0, max);
}

function firstName(name) {
  return clean(name, 80).split(/\s+/)[0] || '';
}

function whoLabel(c) {
  if (!c) return 'A visitor';
  const person = clean(c.contactName, 80);
  const biz = clean(c.business, 120);
  if (person && biz) return `${person} (${biz})`;
  return biz || person || 'An outreach contact';
}

// ---------------------------------------------------------------------------
// Phone alerts (ntfy.sh push). Free; Anay installs the ntfy app and subscribes to the
// secret topic shown in Admin > Live chat > Alerts. NTFY_BASE lets emulator tests capture it.
// ---------------------------------------------------------------------------
async function notificationSettings() {
  try {
    const s = await db.collection('settings').doc('notifications').get();
    return s.exists ? s.data() : {};
  } catch (e) {
    return {};
  }
}

async function pushAlert(title, message, { priority = 'high', tags = 'speech_balloon' } = {}) {
  const s = await notificationSettings();
  const topic = clean(s.ntfyTopic, 64);
  if (!/^[A-Za-z0-9_-]{12,64}$/.test(topic)) return false;
  try {
    const res = await fetch(`${process.env.NTFY_BASE || 'https://ntfy.sh'}/${topic}`, {
      method: 'POST',
      headers: {
        Title: clean(title, 120).replace(/[^\x20-\x7E]/g, ''),
        Priority: priority,
        Tags: tags,
        Click: ADMIN_URL,
      },
      body: clean(message, 1000),
    });
    if (!res.ok) console.error('ntfy push failed', res.status);
    return res.ok;
  } catch (e) {
    console.error('ntfy push failed', e);
    return false;
  }
}

async function emailAlert(subject, title, pairs) {
  try {
    await helpers().notifyAdmins(subject, title, pairs);
  } catch (e) {
    console.error('Admin email alert failed', e);
  }
}

// Stop a flood of fake chats from flooding Anay's phone and inbox.
async function alertsThrottled() {
  const since = Timestamp.fromMillis(Date.now() - 10 * 60 * 1000);
  const recent = await db.collection('chats').where('createdAt', '>', since).count().get();
  return recent.data().count > 15;
}

// ---------------------------------------------------------------------------
// Outreach
// ---------------------------------------------------------------------------
async function logEvent(token, type, extra = {}) {
  try {
    await db.collection('outreachEvents').add({ token, type, at: FieldValue.serverTimestamp(), ...extra });
  } catch (e) {
    console.error('outreach event failed', e);
  }
}

async function getContact(token) {
  if (!TOKEN_RE.test(token)) return null;
  const snap = await db.collection('outreachContacts').doc(token).get();
  return snap.exists ? { ref: snap.ref, ...snap.data() } : null;
}

async function unsubscribe(token, how) {
  const c = await getContact(token);
  await logEvent(token, 'unsubscribe', { how });
  if (!c) return false;
  if (c.status !== 'unsubscribed') {
    await c.ref.update({ status: 'unsubscribed', unsubscribedAt: FieldValue.serverTimestamp() });
    const email = clean(c.email, 200).toLowerCase();
    if (email) await db.collection('doNotContact').doc(email).set({ email, token, at: FieldValue.serverTimestamp() }, { merge: true });
    await helpers().logActivity('outreach_unsubscribe', `${whoLabel(c)} unsubscribed from outreach emails`, { token });
  }
  return true;
}

/** HTTP: /o/{token}.gif, /i/{token}, /u/{token} (through hosting rewrites). */
exports.outreachTrack = functions.https.onRequest(async (req, res) => {
  const m = /^\/(o|i|u)\/([A-Za-z0-9]{8,16})(\.gif)?\/?$/.exec(req.path || '');
  res.set('Cache-Control', 'no-store, max-age=0');
  if (!m) { res.redirect(302, SITE_URL); return; }
  const [, kind, token] = m;
  const ua = clean(req.get('user-agent'), 200);

  if (kind === 'o') {
    try {
      const c = await getContact(token);
      if (c) {
        await c.ref.update({
          opens: FieldValue.increment(1),
          lastOpenAt: FieldValue.serverTimestamp(),
          ...(c.firstOpenAt ? {} : { firstOpenAt: FieldValue.serverTimestamp() }),
        });
        await logEvent(token, 'open', { ua });
      }
    } catch (e) {
      console.error('open pixel failed', e);
    }
    res.set('Content-Type', 'image/gif');
    res.status(200).send(PIXEL);
    return;
  }

  if (kind === 'i') {
    // Only a hint: scanners hit this too. The landing page confirms the real click.
    await logEvent(token, 'interest_link_hit', { ua });
    res.redirect(302, `${SITE_URL}/interested?t=${token}`);
    return;
  }

  // kind === 'u'
  if (req.method === 'POST') {
    // RFC 8058 one-click unsubscribe: the mail app itself posts here.
    await unsubscribe(token, 'one_click_header');
    res.status(200).send('Unsubscribed');
    return;
  }
  res.redirect(302, `${SITE_URL}/unsubscribe?t=${token}`);
});

/**
 * Callable used by the public site for outreach recipients.
 *   { action: 'lookup', token }                       -> { found, firstName, business, email, city }
 *   { action: 'interest', token }                     -> records the "I'm interested" click, alerts Anay once
 *   { action: 'unsubscribe', token }                  -> do not contact
 *   { action: 'visit', token, sessionId, page, section } -> tags this visitor in the admin portal
 */
exports.outreachAction = withEmail.https.onCall(async (data) => {
  const action = clean(data && data.action, 20);
  const token = clean(data && data.token, 16);
  if (!TOKEN_RE.test(token)) return { found: false };
  const c = await getContact(token);

  if (action === 'unsubscribe') {
    await unsubscribe(token, 'page');
    return { ok: true };
  }
  if (!c) {
    if (action === 'interest') await logEvent(token, 'interest_unknown_token');
    return { found: false };
  }
  if (c.status === 'unsubscribed' && action !== 'lookup') return { found: true, unsubscribed: true };

  if (action === 'lookup') {
    return {
      found: true,
      unsubscribed: c.status === 'unsubscribed',
      firstName: firstName(c.contactName),
      contactName: clean(c.contactName, 80),
      business: clean(c.business, 120),
      email: c.status === 'unsubscribed' ? '' : clean(c.email, 200),
      city: clean(c.city, 80),
    };
  }

  if (action === 'interest') {
    const first = !c.interestedAt;
    await c.ref.update({
      interestClicks: FieldValue.increment(1),
      lastInterestAt: FieldValue.serverTimestamp(),
      ...(first ? { interestedAt: FieldValue.serverTimestamp(), status: 'interested' } : {}),
    });
    await logEvent(token, 'interest');
    if (first) {
      const who = whoLabel(c);
      await helpers().logActivity('outreach_interest', `${who} clicked "I'm interested"`, { token });
      await Promise.all([
        emailAlert(`${clean(c.business, 80) || who} is interested - InnoVend outreach`, `${who} clicked "I'm interested"`, [
          ['Business', c.business], ['Contact', c.contactName], ['Email', c.email], ['Phone', c.phone],
          ['Category', c.category], ['City', c.city], ['Next step', 'Reach out within 3 business days (sooner is better).'],
        ]),
        pushAlert(`${clean(c.business, 60) || 'Someone'} is interested!`, `${who} clicked "I'm interested" in your outreach email.`, { priority: 'urgent', tags: 'tada' }),
      ]);
    }
    return { found: true, ok: true, firstName: firstName(c.contactName), business: clean(c.business, 120) };
  }

  if (action === 'visit') {
    const sessionId = clean(data && data.sessionId, 80);
    if (!SESSION_RE.test(sessionId)) return { found: true };
    const page = clean(data && data.page, 200) || '/';
    const section = clean(data && data.section, 100) || 'Home';
    const vRef = db.collection('outreachVisitors').doc(sessionId);
    const prev = await vRef.get();
    await vRef.set({
      token, sessionId, business: clean(c.business, 120), contactName: clean(c.contactName, 80),
      page, section, lastSeen: FieldValue.serverTimestamp(),
      ...(prev.exists ? {} : { firstSeen: FieldValue.serverTimestamp() }),
    }, { merge: true });
    const lastSection = prev.exists ? prev.data().section : '';
    await c.ref.update({
      lastVisitAt: FieldValue.serverTimestamp(), lastPage: section,
      ...(prev.exists ? {} : { visits: FieldValue.increment(1) }),
      ...(c.firstVisitAt ? {} : { firstVisitAt: FieldValue.serverTimestamp() }),
    });
    if (!prev.exists) {
      await logEvent(token, 'visit', { sessionId, section });
      // Phone ping when a recipient arrives (at most once every 30 minutes per recipient).
      const lastPing = c.lastVisitPingAt && c.lastVisitPingAt.toMillis ? c.lastVisitPingAt.toMillis() : 0;
      if (Date.now() - lastPing > 30 * 60 * 1000) {
        await c.ref.update({ lastVisitPingAt: FieldValue.serverTimestamp() });
        await pushAlert(`${clean(c.business, 60) || whoLabel(c)} is on the website`, `${whoLabel(c)} opened innovend.net from your email (${section}). Open the admin portal to message them.`, { priority: 'default', tags: 'eyes' });
      }
    } else if (lastSection !== section) {
      await logEvent(token, 'page', { sessionId, section });
    }
    return { found: true };
  }
  return { found: true };
});

// ---------------------------------------------------------------------------
// Live chat
// ---------------------------------------------------------------------------
async function addMessage(chatRef, from, text, extra = {}) {
  await chatRef.collection('messages').add({ from, text: clean(text, 2000), at: FieldValue.serverTimestamp(), ...extra });
}

/**
 * Visitor sends a chat message.
 * data: { chatId?, sessionId, text, page, section, outreachToken? }
 * Returns { chatId }. Replies show up in the widget through its Firestore listener.
 */
exports.chatSend = withEmail.https.onCall(async (data) => {
  const sessionId = clean(data && data.sessionId, 80);
  if (!SESSION_RE.test(sessionId)) throw new HttpsError('invalid-argument', 'Please refresh the page and try again.');
  const text = clean(data && data.text, MAX_MESSAGE_CHARS);
  if (!text) throw new HttpsError('invalid-argument', 'Please type a message.');
  const page = clean(data && data.page, 200) || '/';
  const section = clean(data && data.section, 100) || 'Home';
  let chatId = clean(data && data.chatId, 40);

  let chatRef;
  let chat;
  if (chatId) {
    if (!CHAT_ID_RE.test(chatId)) throw new HttpsError('invalid-argument', 'Chat not found.');
    chatRef = db.collection('chats').doc(chatId);
    const snap = await chatRef.get();
    if (!snap.exists || snap.data().sessionId !== sessionId) throw new HttpsError('not-found', 'Chat not found. Please start a new chat.');
    chat = snap.data();
    if ((chat.visitorMessages || 0) >= MAX_VISITOR_MESSAGES) throw new HttpsError('resource-exhausted', 'This chat is full. Please email hello@innovend.net.');
  } else {
    // At most 3 new chats per browser session per hour.
    const hourAgo = Timestamp.fromMillis(Date.now() - 60 * 60 * 1000);
    const mine = await db.collection('chats').where('sessionId', '==', sessionId).get();
    if (mine.docs.filter((d) => (d.data().createdAt && d.data().createdAt.toMillis() > hourAgo.toMillis())).length >= 3) {
      throw new HttpsError('resource-exhausted', 'Please wait a bit before starting another chat.');
    }
    chatId = crypto.randomBytes(15).toString('base64url');
    chatRef = db.collection('chats').doc(chatId);
    const token = clean(data && data.outreachToken, 16);
    const contact = TOKEN_RE.test(token) ? await getContact(token) : null;
    chat = {
      sessionId,
      status: 'bot',
      createdAt: FieldValue.serverTimestamp(),
      startedBy: 'visitor',
      visitorMessages: 0,
      misses: 0,
      ...(contact ? { outreachToken: token, business: clean(contact.business, 120), contactName: clean(contact.contactName, 80) } : {}),
    };
    await chatRef.set(chat);
    chat.isNew = true;
  }

  await addMessage(chatRef, 'visitor', text);
  const update = {
    page, section,
    lastMessageAt: FieldValue.serverTimestamp(),
    lastFrom: 'visitor',
    lastText: clean(text, 200),
    visitorMessages: FieldValue.increment(1),
    adminUnread: FieldValue.increment(1),
  };

  const who = whoLabel(chat.outreachToken ? chat : null);
  const alerts = [];
  let wantsHuman = false;

  if (chat.status === 'bot') {
    const reply = botReply(text, { misses: chat.misses || 0 });
    await addMessage(chatRef, 'bot', reply.text, { quick: reply.quick || [], ...(reply.action ? { action: reply.action } : {}) });
    update.misses = reply.topic.startsWith('fallback') ? (chat.misses || 0) + 1 : 0;
    if (reply.contact) {
      if (reply.contact.email) update.visitorEmail = clean(reply.contact.email, 200);
      if (reply.contact.phone) update.visitorPhone = clean(reply.contact.phone, 30);
    }
    if (reply.action === 'human') { update.status = 'waiting'; update.wantsHumanAt = FieldValue.serverTimestamp(); wantsHuman = true; }
  }
  await chatRef.update(update);

  const throttled = (chat.isNew || wantsHuman) ? await alertsThrottled() : true;
  if (!throttled && chat.isNew) {
    alerts.push(
      pushAlert(`Website chat: ${chat.outreachToken ? clean(chat.business, 50) || who : 'new visitor'}`, `${who} on ${section}: "${clean(text, 300)}"`),
      emailAlert(`New website chat${chat.outreachToken ? `: ${clean(chat.business, 60)}` : ''} - InnoVend`, `${who} started a chat on the website`, [
        ['Who', who], ['Page', section], ['Message', text], ['Reply', 'Open the admin portal, Live chat tab, to reply on the website.'],
      ]),
    );
  } else if (!throttled && wantsHuman) {
    alerts.push(pushAlert('Visitor asked for you', `${who} on ${section} wants to talk to a person: "${clean(text, 300)}"`, { priority: 'urgent', tags: 'raising_hand' }));
  } else if (!chat.isNew && (chat.status === 'human' || chat.status === 'waiting')) {
    // Anay is (or should be) answering: ping at most every 3 minutes per chat.
    const last = chat.lastPushAt && chat.lastPushAt.toMillis ? chat.lastPushAt.toMillis() : 0;
    if (Date.now() - last > 3 * 60 * 1000) {
      alerts.push(chatRef.update({ lastPushAt: FieldValue.serverTimestamp() }), pushAlert(`New chat message from ${clean(who, 60)}`, `"${clean(text, 300)}"`));
    }
  }
  if (chat.isNew) await helpers().logActivity('chat_started', `${who} started a website chat`, { chatId });
  await Promise.all(alerts);
  return { chatId };
});

// Exported for tests.
Object.defineProperty(exports, '_outreachInternals', { value: { botReply, TOKEN_RE }, enumerable: false });

// ---------------------------------------------------------------------------
// Outreach register: the send script adds each recipient right before emailing them, so the
// Outreach tab tracks everyone with no manual import.
// POST https://us-central1-innovend-980b3.cloudfunctions.net/outreachRegister
//   Authorization: Bearer <OUTREACH_REGISTER_KEY>
//   { "contacts": [{ token, business, contactName, email, category, city, phone, sentAt }] }  (max 500)
//   or one contact object as the body.
// Reply: { results: [{ token, ok, created?, skipped?: 'unsubscribed' | 'bad_token' | 'bad_email' }] }
// Anyone on the do not contact list comes back skipped: 'unsubscribed'. Do not email them.
// ---------------------------------------------------------------------------
function keyMatches(given) {
  let want = '';
  try { want = OUTREACH_REGISTER_KEY.value(); } catch (e) { want = ''; }
  if (!want || want.length < 24 || !given) return false;
  const a = crypto.createHash('sha256').update(String(given)).digest();
  const b = crypto.createHash('sha256').update(want).digest();
  return crypto.timingSafeEqual(a, b);
}

exports.outreachRegister = functions.runWith({ secrets: [OUTREACH_REGISTER_KEY] }).https.onRequest(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (req.method !== 'POST') { res.status(405).json({ error: 'POST only' }); return; }
  const auth = String(req.get('authorization') || '');
  if (!keyMatches(auth.startsWith('Bearer ') ? auth.slice(7).trim() : '')) { res.status(401).json({ error: 'Unauthorized' }); return; }
  const body = req.body || {};
  const list = Array.isArray(body.contacts) ? body.contacts : [body];
  if (!list.length || list.length > 500) { res.status(400).json({ error: 'Send 1 to 500 contacts' }); return; }

  const emails = [...new Set(list.map((c) => clean(c && c.email, 200).toLowerCase()).filter(Boolean))];
  const dnc = new Set();
  for (let i = 0; i < emails.length; i += 100) {
    const refs = emails.slice(i, i + 100).map((e) => db.collection('doNotContact').doc(e));
    (await db.getAll(...refs)).forEach((d) => { if (d.exists) dnc.add(d.id); });
  }
  const tokens = list.map((c) => clean(c && c.token, 16)).filter((t) => TOKEN_RE.test(t));
  const existing = new Set();
  for (let i = 0; i < tokens.length; i += 100) {
    const refs = tokens.slice(i, i + 100).map((t) => db.collection('outreachContacts').doc(t));
    (await db.getAll(...refs)).forEach((d) => { if (d.exists) existing.add(d.id); });
  }

  const results = [];
  const batch = db.batch();
  for (const c of list) {
    const token = clean(c && c.token, 16);
    const email = clean(c && c.email, 200).toLowerCase();
    if (!TOKEN_RE.test(token)) { results.push({ token, ok: false, skipped: 'bad_token' }); continue; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { results.push({ token, ok: false, skipped: 'bad_email' }); continue; }
    if (dnc.has(email)) { results.push({ token, ok: false, skipped: 'unsubscribed' }); continue; }
    const data = {
      business: clean(c.business, 120), contactName: clean(c.contactName, 80), email,
      category: clean(c.category, 60), city: clean(c.city, 80), phone: clean(c.phone, 30),
      registeredAt: FieldValue.serverTimestamp(),
    };
    const sent = c.sentAt ? new Date(c.sentAt) : null;
    if (sent && !Number.isNaN(sent.getTime())) data.sentAt = Timestamp.fromDate(sent);
    const isNew = !existing.has(token);
    if (isNew) Object.assign(data, { importedAt: FieldValue.serverTimestamp(), status: 'new', opens: 0, visits: 0 });
    batch.set(db.collection('outreachContacts').doc(token), data, { merge: true });
    results.push({ token, ok: true, created: isNew });
  }
  await batch.commit();
  res.status(200).json({ results });
});

