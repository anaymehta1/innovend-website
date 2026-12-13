/**
 * InnoVend client onboarding, client portal requests and admin notifications.
 *
 * Flow (admin side):
 *   1. Admin clicks "Onboard client" in the admin portal and fills the wizard.
 *   2. createOnboardingInvite creates/links the business (+ optional machine),
 *      makes a one-time invite link (emailed via Resend) and a separate
 *      6-character access code that the admin shares by text or phone.
 *   3. The client opens the link, enters the access code, sets a password and
 *      accepts the terms. completeOnboarding creates their portal account.
 *
 * Security:
 *   - Invite link token and access code are random and only stored as SHA-256 hashes.
 *   - Link + code are both required (two channels: email + text/phone).
 *   - Invites expire after 7 days, are single use, lock after 5 wrong codes,
 *     and can be revoked or re-issued (re-issuing kills the old link and code).
 *   - Every portal account is role "client"; only Cloud Functions or an admin
 *     can change role, business or machine links (enforced in firestore.rules).
 */
const functions = require('firebase-functions');
const admin = require('firebase-admin');
const crypto = require('crypto');
const { defineSecret } = require('firebase-functions/params');
const { brandedEmail, emailButton } = require('./emailTemplates');

if (!admin.apps.length) admin.initializeApp();
const db = admin.firestore();
const auth = admin.auth();
// Modular import: works the same in production and in the local emulator.
const { FieldValue, Timestamp } = require('firebase-admin/firestore');

const RESEND_API_KEY = defineSecret('RESEND_API_KEY');
const EMAIL_FROM = 'InnoVend <hello@innovend.net>';
const REPLY_TO = 'anay.mehta@innovend.net';
const SITE_URL = 'https://innovend.net';
const DEFAULT_ADMIN_EMAILS = ['anay.mehta@innovend.net'];
const INVITE_TTL_DAYS = 7;
const MAX_CODE_ATTEMPTS = 5;
const CODE_TTL_MIN = 15;      // emailed code is good for 15 minutes
const SESSION_TTL_MIN = 45;   // the whole setup must finish within 45 minutes of opening the link
const MAX_CODE_SENDS = 3;     // first code plus 2 "send a new code" taps

const withEmail = functions.runWith({ secrets: [RESEND_API_KEY] });
const HttpsError = functions.https.HttpsError;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function esc(value) {
  return String(value === undefined || value === null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function clean(value, max = 500) {
  if (value === undefined || value === null) return '';
  return String(value).trim().slice(0, max);
}

function sha256(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

function safeEqual(a, b) {
  const ab = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
}

function normalizeCode(code) {
  return String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function isEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || ''));
}

function maskEmail(email) {
  const [user, domain] = String(email).split('@');
  if (!domain) return email;
  return `${user.slice(0, 2)}${'*'.repeat(Math.max(1, user.length - 2))}@${domain}`;
}

function formatPhone(digits) {
  const d = String(digits || '').replace(/\D/g, '');
  if (d.length === 10) return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
  return d;
}

async function requireAdmin(context) {
  if (!context.auth) throw new HttpsError('unauthenticated', 'Please sign in.');
  const snap = await db.collection('users').doc(context.auth.uid).get();
  if (!snap.exists || snap.data().role !== 'admin') {
    throw new HttpsError('permission-denied', 'Only InnoVend admins can do this.');
  }
  return snap.data();
}

async function getAdminEmails() {
  try {
    const snap = await db.collection('settings').doc('notifications').get();
    const list = snap.exists ? (snap.data().adminEmails || []) : [];
    const valid = list.map((e) => String(e).trim().toLowerCase()).filter(isEmail);
    return valid.length ? valid : DEFAULT_ADMIN_EMAILS;
  } catch (e) {
    return DEFAULT_ADMIN_EMAILS;
  }
}

async function sendEmail(to, subject, html, options = {}) {
  let apiKey = '';
  try { apiKey = RESEND_API_KEY.value(); } catch (e) { apiKey = ''; }
  if (!apiKey) throw new Error('Email service not configured (RESEND_API_KEY missing)');
  // RESEND_API_BASE lets the local emulator tests capture emails instead of sending them.
  const response = await fetch(`${process.env.RESEND_API_BASE || 'https://api.resend.com'}/emails`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: EMAIL_FROM,
      to: Array.isArray(to) ? to : [to],
      subject,
      html,
      reply_to: options.replyTo || REPLY_TO,
    }),
  });
  const body = await response.text();
  if (!response.ok) throw new Error(`Resend send failed (HTTP ${response.status}): ${body}`);
  return JSON.parse(body);
}

/** Branded email (shared InnoVend template from emailTemplates.js). `bodyHtml` must already be escaped. */
function layout(title, bodyHtml, button, preheader = '') {
  const btn = button
    ? emailButton(button.url, button.label)
    : '';
  return brandedEmail({ preheader: preheader || title, title, bodyHtml: `${bodyHtml}${btn}` });
}

function rows(pairs) {
  return `<table style="width:100%;border-collapse:collapse;font-size:14px;">${pairs
    .filter(([, v]) => v !== undefined && v !== null && String(v).trim() !== '')
    .map(([k, v]) => `<tr><td style="padding:6px 8px 6px 0;color:#64748b;vertical-align:top;white-space:nowrap;">${esc(k)}</td><td style="padding:6px 0;">${esc(v)}</td></tr>`)
    .join('')}</table>`;
}

async function notifyAdmins(subject, title, pairs, extraHtml = '') {
  const to = await getAdminEmails();
  const html = layout(title, `${rows(pairs)}${extraHtml}`, { url: `${SITE_URL}/admin-access-secure-portal`, label: 'Open admin portal' });
  return sendEmail(to, subject, html);
}

async function logActivity(type, summary, data = {}) {
  try {
    await db.collection('adminActivity').add({
      type,
      summary: clean(summary, 300),
      data,
      createdAt: FieldValue.serverTimestamp(),
    });
  } catch (e) {
    console.error('logActivity failed', e);
  }
}

// Machine IDs: "VM" + 3 digits (VM101), growing to 4 or 5 digits only after VM999.
const MACHINE_ID_RE = /^VM\d{3,5}$/;
async function nextMachineId() {
  const snap = await db.collection('machines').select().get();
  const nums = snap.docs.map((d) => /^VM(\d{3,5})$/.exec(d.id)).filter(Boolean).map((x) => Number(x[1]));
  return `VM${String(Math.max(100, ...nums) + 1).padStart(3, '0')}`;
}
async function machineLabelById(id) {
  if (!id) return '';
  try {
    const d = await db.collection('machines').doc(id).get();
    const loc = d.exists ? d.data().facilityLocation : '';
    return loc ? `${id} (${loc})` : id;
  } catch (e) { return id; }
}

function inviteLink(inviteId, token) {
  return `${SITE_URL}/welcome?invite=${encodeURIComponent(`${inviteId}.${token}`)}`;
}

function parseInviteParam(param) {
  const raw = String(param || '');
  const dot = raw.indexOf('.');
  if (dot < 1) throw new HttpsError('invalid-argument', 'This invite link is not valid. Please use the link from your email.');
  return { inviteId: raw.slice(0, dot), token: raw.slice(dot + 1) };
}

async function loadInviteByParam(param) {
  const { inviteId, token } = parseInviteParam(param);
  if (!/^[A-Za-z0-9]{10,40}$/.test(inviteId)) {
    throw new HttpsError('invalid-argument', 'This invite link is not valid.');
  }
  const ref = db.collection('onboardingInvites').doc(inviteId);
  const snap = await ref.get();
  if (snap.exists && snap.data().status === 'completed') {
    throw new HttpsError('already-exists', 'This invite was already used to set up a portal. Please sign in at innovend.net with Log In instead.');
  }
  if (snap.exists && snap.data().status === 'revoked') {
    throw new HttpsError('permission-denied', 'This invite was cancelled. Please contact InnoVend for a new one.');
  }
  if (!snap.exists || !safeEqual(sha256(token), snap.data().tokenHash || '')) {
    throw new HttpsError('not-found', 'This invite link is not valid or has been replaced by a newer one. Please use the latest email from InnoVend.');
  }
  const invite = snap.data();
  if (invite.status === 'completed') throw new HttpsError('already-exists', 'This invite was already used. Please sign in to the client portal instead.');
  if (invite.status === 'revoked') throw new HttpsError('permission-denied', 'This invite was cancelled. Please contact InnoVend for a new one.');
  if (invite.status === 'locked') throw new HttpsError('permission-denied', 'This invite is locked after too many wrong codes. Please contact InnoVend for a new one.');
  if (invite.expiresAt && invite.expiresAt.toDate() < new Date()) {
    throw new HttpsError('deadline-exceeded', 'This invite link has expired. Tap "Email me a new link" and we will send a fresh one to the email address on your invite.');
  }
  return { ref, invite, inviteId };
}

const LINK_USED_MSG = 'This one time link was already used. For your security each link works only once. Tap "Email me a new link" below and we will send a fresh one to the email address on your invite.';
const MAX_LINK_REQUESTS = 3;
const LINK_REQUEST_GAP_MS = 60 * 1000;

/** The link is one time: it only works while the invite is still unopened. */
function requireUnopened(invite) {
  if (invite.status !== 'sent') throw new HttpsError('failed-precondition', LINK_USED_MSG);
}

/** Every step after opening the link must come from the same browser tab (session token kept only in memory). */
function requireSession(invite, sessionToken) {
  const ok = invite.sessionHash && safeEqual(sha256(String(sessionToken || '')), invite.sessionHash);
  if (!ok) throw new HttpsError('failed-precondition', LINK_USED_MSG);
  if (invite.sessionExpiresAt && invite.sessionExpiresAt.toDate() < new Date()) {
    throw new HttpsError('deadline-exceeded', 'This setup took too long and timed out for your security. Tap "Email me a new link" to start again.');
  }
}

function makeEmailCode() {
  return String(crypto.randomInt(0, 1000000)).padStart(6, '0');
}

function codeEmailHtml(invite, code) {
  return layout('Your InnoVend activation code', `
    <p>Hi ${esc(invite.firstName)},</p>
    <p>Here is the activation code for the setup page you just opened:</p>
    <p style="font-size:30px;font-weight:bold;letter-spacing:8px;margin:16px 0;font-family:Menlo,Consolas,monospace;">${esc(code)}</p>
    <p>It works for ${CODE_TTL_MIN} minutes. Type it into the InnoVend page that is still open. Do not close or refresh that page, or you will need a new invite.</p>
    <p style="color:#64748b;font-size:13px;">InnoVend will never call or text you to ask for this code. If you did not just open an InnoVend setup link, ignore this email and let us know at hello@innovend.net.</p>`,
  null, `Your InnoVend activation code is ${code}`);
}

async function checkAccessCode(ref, invite, accessCode) {
  if (invite.codeExpiresAt && invite.codeExpiresAt.toDate() < new Date()) {
    throw new HttpsError('deadline-exceeded', 'That code expired. Tap "Email me a new code" to get a fresh one.');
  }
  if (invite.codeHash && safeEqual(sha256(normalizeCode(accessCode)), invite.codeHash)) return true;
  const attempts = (invite.codeAttempts || 0) + 1;
  const update = { codeAttempts: attempts, updatedAt: FieldValue.serverTimestamp() };
  if (attempts >= MAX_CODE_ATTEMPTS) update.status = 'locked';
  await ref.update(update);
  if (attempts >= MAX_CODE_ATTEMPTS) {
    await logActivity('invite_locked', `Invite for ${invite.email} locked after ${attempts} wrong access codes`, { inviteId: ref.id });
    notifyAdmins('Security: onboarding invite locked - InnoVend', 'Onboarding invite locked', [
      ['Person', `${invite.firstName} ${invite.lastName}`],
      ['Email', invite.email],
      ['Invited as', invite.kind === 'admin' ? 'Admin' : `Client at ${invite.businessName}`],
      ['Reason', `${attempts} wrong codes`],
    ], '<p>If this was your client, open the admin portal and press <b>Resend</b> to issue a fresh link and code.</p>').catch(() => {});
    throw new HttpsError('permission-denied', 'Too many wrong codes. This invite is now locked. Please contact InnoVend for a new one.');
  }
  throw new HttpsError('permission-denied', `That code is not right. ${MAX_CODE_ATTEMPTS - attempts} tries left.`);
}

function inviteWhat(invite) {
  return invite.kind === 'admin' ? 'an InnoVend admin account' : `the InnoVend client portal for <b>${esc(invite.businessName)}</b>`;
}

function steps() {
  return `
    <ol style="padding-left:20px;">
      <li>Open the one time setup link${'{LINKWHO}'}.</li>
      <li>Tap <b>Start setup</b>. We email you a 6 digit activation code right then.</li>
      <li>Enter the code on that same page, without closing or refreshing it.</li>
      <li>Create your password. Done.</li>
    </ol>`;
}

/** linkDelivery 'email': the email carries the link. 'me': Anay sends the link himself, the email is a heads up. */
function inviteEmailHtml(invite, link) {
  const byEmail = invite.linkDelivery === 'email';
  const sender = invite.createdByName || 'Anay';
  const intro = invite.kind === 'admin'
    ? `<p>${esc(sender)} added you as an <b>admin</b> on innovend.net. You will be able to manage clients, machines, requests and invites.</p>`
    : `<p>Welcome to InnoVend! We have set up a client portal for <b>${esc(invite.businessName)}</b>. In the portal you can see your machine details, request restocks or service, report an issue and keep your contact info up to date.</p>`;
  const body = `
    <p>Hi ${esc(invite.firstName)},</p>
    ${intro}
    <p><b>How to set up ${inviteWhat(invite)} (about 2 minutes):</b></p>
    ${steps().replace('{LINKWHO}', byEmail ? ' (the button below)' : ` that ${esc(sender)} sends you by text or message`)}
    <p style="color:#64748b;font-size:13px;">For your security the link works only once and expires in ${INVITE_TTL_DAYS} days. If you leave the page before you finish, ask ${esc(sender)} for a new one. If you did not expect this email, you can ignore it.</p>`;
  const title = invite.kind === 'admin' ? 'You have been added as an InnoVend admin' : 'Your InnoVend client portal is ready';
  return layout(title, body, byEmail ? { url: link, label: 'Start my setup' } : null,
    byEmail ? 'Your one time setup link is inside.' : `${sender} will send you a one time setup link.`);
}

function smsText(invite, link) {
  const what = invite.kind === 'admin' ? 'your InnoVend admin account' : 'your InnoVend client portal';
  return `Hi ${invite.firstName}, this is ${invite.createdByName ? invite.createdByName.split(' ')[0] : 'Anay'} from InnoVend. Here is your one time link to set up ${what}: ${link}\nWhen you tap Start, a 6 digit code is emailed to ${invite.email}. Enter it on the same page without leaving it. The link expires in ${INVITE_TTL_DAYS} days.`;
}

// ---------------------------------------------------------------------------
// Admin: onboarding
// ---------------------------------------------------------------------------

exports.createOnboardingInvite = withEmail.https.onCall(async (data, context) => {
  const adminUser = await requireAdmin(context);
  const kind = data.kind === 'admin' ? 'admin' : 'client';
  const linkDelivery = data.linkDelivery === 'email' ? 'email' : 'me';

  const contact = {
    firstName: clean(data.firstName, 60),
    lastName: clean(data.lastName, 60),
    email: clean(data.email, 200).toLowerCase(),
    phone: clean(data.phone, 30).replace(/\D/g, ''),
    title: clean(data.title, 80),
  };
  if (!contact.firstName || !contact.lastName) throw new HttpsError('invalid-argument', 'First and last name are required.');
  if (!isEmail(contact.email)) throw new HttpsError('invalid-argument', 'A valid email is required.');
  if (contact.phone && contact.phone.length !== 10) throw new HttpsError('invalid-argument', 'Phone must be 10 digits.');

  // Refuse duplicate open invites for the same email.
  let open = { empty: true };
  try {
    open = await db.collection('onboardingInvites')
      .where('email', '==', contact.email)
      .where('status', 'in', ['sent', 'opened', 'verified'])
      .limit(1).get();
  } catch (e) {
    console.warn('Duplicate invite check skipped', e.message);
  }
  if (!open.empty) {
    throw new HttpsError('already-exists', 'There is already an open invite for this email. Use Resend on that invite instead.');
  }
  try {
    await auth.getUserByEmail(contact.email);
    throw new HttpsError('already-exists', kind === 'admin'
      ? 'This email already has an account. Open it from the Clients tab and change its role to admin there instead.'
      : 'This email already has a portal account. Link it to the business from the Clients tab instead.');
  } catch (e) {
    if (e instanceof HttpsError) throw e;
    // auth/user-not-found is the good case
  }

  let businessId = '';
  let businessName = '';
  const machineIds = [];
  if (kind === 'client') {

  // Business: link existing or create.
  businessId = clean(data.businessId, 60);
  businessName = clean(data.businessName, 120);
  const location = {
    address: clean(data.address, 200),
    city: clean(data.city, 80),
    state: clean(data.state, 2).toUpperCase() || 'MD',
    zip: clean(data.zip, 10),
  };
  if (businessId) {
    const b = await db.collection('businesses').doc(businessId).get();
    if (!b.exists) throw new HttpsError('not-found', 'That business no longer exists.');
    businessName = b.data().businessName;
  } else {
    if (!businessName) throw new HttpsError('invalid-argument', 'Business name is required.');
    const ref = await db.collection('businesses').add({
      businessName,
      businessType: clean(data.businessType, 40) || 'other',
      primaryContact: {
        name: `${contact.firstName} ${contact.lastName}`,
        email: contact.email,
        phone: contact.phone,
      },
      primaryLocation: location,
      status: 'onboarding',
      users: [],
      machines: [],
      settings: { allowEmployeeAccess: true, notifyOnRestock: true, preferredContactMethod: 'email' },
      createdAt: FieldValue.serverTimestamp(),
      createdBy: context.auth.uid,
      updatedAt: FieldValue.serverTimestamp(),
    });
    businessId = ref.id;
  }

  // Optional machine.
  if (data.machine && data.machine.add) {
    const m = data.machine;
    const wanted = clean(m.machineId, 10).toUpperCase();
    if (wanted && !MACHINE_ID_RE.test(wanted)) throw new HttpsError('invalid-argument', 'Machine IDs look like VM123: "VM" and 3 to 5 numbers.');
    const machineId = wanted || await nextMachineId();
    const existing = await db.collection('machines').doc(machineId).get();
    if (existing.exists) throw new HttpsError('already-exists', `Machine ID ${machineId} already exists.`);
    await db.collection('machines').doc(machineId).create({
      machineId,
      businessId,
      assignedUsers: [],
      primaryContact: null,
      location: m.sameAddress === false ? {
        address: clean(m.address, 200), city: clean(m.city, 80), state: clean(m.state, 2).toUpperCase() || 'MD', zip: clean(m.zip, 10),
      } : location,
      facilityLocation: clean(m.facilityLocation, 80),
      machineType: clean(m.machineType, 30) || 'combo',
      installDate: m.installDate ? Timestamp.fromDate(new Date(m.installDate)) : null,
      contractSignedDate: null,
      contractEndDate: m.contractEndDate ? Timestamp.fromDate(new Date(m.contractEndDate)) : null,
      contractPdfUrl: null,
      machinePhotoUrl: null,
      status: clean(m.status, 30) || 'pending-install',
      stats: { totalSales: 0, totalTransactions: 0, lastRestocked: null },
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    await db.collection('businesses').doc(businessId).update({
      machines: FieldValue.arrayUnion(machineId),
      updatedAt: FieldValue.serverTimestamp(),
    });
    machineIds.push(machineId);
  }
  } // end client only

  const inviteRef = db.collection('onboardingInvites').doc();
  const token = crypto.randomBytes(24).toString('base64url');
  const invite = {
    ...contact,
    kind,
    businessId: businessId || null,
    businessName: kind === 'admin' ? 'InnoVend (admin)' : businessName,
    machineIds,
    tokenHash: sha256(token),
    codeHash: '',
    linkDelivery,
    codeDelivery: 'email-on-open',
    codeAttempts: 0,
    status: 'sent',
    personalNote: clean(data.personalNote, 1000),
    expiresAt: Timestamp.fromDate(new Date(Date.now() + INVITE_TTL_DAYS * 86400000)),
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
    createdBy: context.auth.uid,
    createdByName: `${adminUser.firstName || ''} ${adminUser.lastName || ''}`.trim(),
    sentCount: 1,
    emailStatus: 'pending',
  };
  await inviteRef.set(invite);

  const link = inviteLink(inviteRef.id, token);
  let emailSent = false;
  let emailError = '';
  try {
    let html = inviteEmailHtml(invite, link);
    if (invite.personalNote) {
      html = html.replace('<p><b>How to set up', `<p style="background-color:#eef6fe;border-left:3px solid #1d6fd6;padding:12px 16px;border-radius:8px;">${esc(invite.personalNote)}</p><p><b>How to set up`);
    }
    const subject = kind === 'admin' ? 'You have been added as an InnoVend admin' : `${businessName}: your InnoVend client portal invite`;
    await sendEmail(contact.email, subject, html);
    emailSent = true;
  } catch (e) {
    console.error('Invite email failed', e);
    emailError = e.message;
  }
  await inviteRef.update({ emailStatus: emailSent ? 'sent' : 'failed', emailError: emailError || null });
  await logActivity(kind === 'admin' ? 'admin_invite_created' : 'invite_created',
    `${kind === 'admin' ? 'Admin' : 'Onboarding'} invite created for ${contact.firstName} ${contact.lastName} (${kind === 'admin' ? contact.email : businessName})`,
    { inviteId: inviteRef.id, businessId: businessId || null });
  if (kind === 'admin') {
    notifyAdmins('Security: new admin invite created - InnoVend', 'A new admin invite was created', [
      ['Invited', `${contact.firstName} ${contact.lastName}`],
      ['Email', contact.email],
      ['Created by', invite.createdByName || context.auth.uid],
    ], '<p>If you did not expect this, cancel the invite from the Onboarding tab right away.</p>').catch(() => {});
  }

  return {
    success: true,
    inviteId: inviteRef.id,
    kind,
    businessId,
    machineIds,
    link,
    linkDelivery,
    emailSent,
    emailError: emailSent ? null : (linkDelivery === 'email'
      ? 'The invite was saved but the email did not send. Copy the link below and send it yourself, or press Resend later.'
      : 'The invite was saved but the heads up email did not send. The link still works: send it below. Their activation code is emailed when they open it, so email must be working.'),
    smsText: smsText(invite, link),
    expiresAt: invite.expiresAt.toDate().toISOString(),
  };
});

exports.resendOnboardingInvite = withEmail.https.onCall(async (data, context) => {
  await requireAdmin(context);
  const ref = db.collection('onboardingInvites').doc(clean(data.inviteId, 60));
  const snap = await ref.get();
  if (!snap.exists) throw new HttpsError('not-found', 'Invite not found.');
  const invite = snap.data();
  if (invite.status === 'completed') throw new HttpsError('failed-precondition', 'This person already finished setup.');

  const token = crypto.randomBytes(24).toString('base64url');
  const linkDelivery = (data.linkDelivery || invite.linkDelivery) === 'email' ? 'email' : 'me';
  const update = {
    tokenHash: sha256(token),
    codeHash: '',
    sessionHash: '',
    codeExpiresAt: null,
    sessionExpiresAt: null,
    codeSends: 0,
    linkDelivery,
    codeDelivery: 'email-on-open',
    codeAttempts: 0,
    status: 'sent',
    expiresAt: Timestamp.fromDate(new Date(Date.now() + INVITE_TTL_DAYS * 86400000)),
    sentCount: FieldValue.increment(1),
    updatedAt: FieldValue.serverTimestamp(),
  };
  await ref.update(update);
  const link = inviteLink(ref.id, token);
  const fresh = { ...invite, linkDelivery };
  let emailSent = false;
  try {
    const subject = invite.kind === 'admin' ? 'Your new InnoVend admin setup link' : `${invite.businessName}: your new InnoVend portal link`;
    await sendEmail(invite.email, subject, inviteEmailHtml(fresh, link));
    emailSent = true;
  } catch (e) {
    console.error('Resend invite email failed', e);
  }
  await ref.update({ emailStatus: emailSent ? 'sent' : 'failed' });
  await logActivity('invite_resent', `New one time link issued for ${invite.email}`, { inviteId: ref.id });
  return { success: true, kind: invite.kind || 'client', link, linkDelivery, emailSent, smsText: smsText(fresh, link), expiresAt: update.expiresAt.toDate().toISOString() };
});

exports.revokeOnboardingInvite = functions.https.onCall(async (data, context) => {
  await requireAdmin(context);
  const ref = db.collection('onboardingInvites').doc(clean(data.inviteId, 60));
  const snap = await ref.get();
  if (!snap.exists) throw new HttpsError('not-found', 'Invite not found.');
  if (snap.data().status === 'completed') throw new HttpsError('failed-precondition', 'Already completed. Disable the client account instead.');
  await ref.update({ status: 'revoked', tokenHash: '', codeHash: '', sessionHash: '', updatedAt: FieldValue.serverTimestamp() });
  await logActivity('invite_revoked', `Invite for ${snap.data().email} cancelled`, { inviteId: ref.id });
  return { success: true };
});

/** Admin: disable or re-enable a client's portal sign in. */
exports.setClientAccess = functions.https.onCall(async (data, context) => {
  await requireAdmin(context);
  const uid = clean(data.uid, 128);
  if (!uid) throw new HttpsError('invalid-argument', 'uid required');
  if (uid === context.auth.uid) throw new HttpsError('failed-precondition', 'You cannot disable your own account.');
  const userRef = db.collection('users').doc(uid);
  const snap = await userRef.get();
  if (!snap.exists) throw new HttpsError('not-found', 'User not found.');
  if (snap.data().role === 'admin') throw new HttpsError('failed-precondition', 'Admin accounts cannot be disabled here.');
  const disabled = !!data.disabled;
  await auth.updateUser(uid, { disabled });
  if (disabled) await auth.revokeRefreshTokens(uid);
  await userRef.update({ status: disabled ? 'disabled' : 'active', updatedAt: FieldValue.serverTimestamp() });
  await logActivity(disabled ? 'client_disabled' : 'client_enabled', `${snap.data().email} portal access ${disabled ? 'disabled' : 're-enabled'}`, { uid });
  return { success: true };
});

/** Admin: send a portal password reset link to a client (uses Firebase's reset flow). */
exports.sendClientPasswordSetup = withEmail.https.onCall(async (data, context) => {
  await requireAdmin(context);
  const uid = clean(data.uid, 128);
  const snap = await db.collection('users').doc(uid).get();
  if (!snap.exists) throw new HttpsError('not-found', 'User not found.');
  const u = snap.data();
  const link = await auth.generatePasswordResetLink(u.email, { url: `${SITE_URL}/?login=1` });
  await sendEmail(u.email, 'Reset your InnoVend portal password', layout('Reset your password', `<p>Hi ${esc(u.firstName)},</p><p>Use the button below to choose a new password for your InnoVend client portal. The link expires in 1 hour.</p>`, { url: link, label: 'Choose a new password' }));
  await logActivity('client_password_reset', `Password reset link sent to ${u.email}`, { uid });
  return { success: true };
});

// ---------------------------------------------------------------------------
// Public: client accepts the invite
// ---------------------------------------------------------------------------

/**
 * Self serve: someone holding a used or expired link can ask for a fresh one.
 * The new link only ever goes to the email on the invite, the old link and any open
 * session die at once, admins are alerted, and the answer never reveals invite details.
 */
exports.requestNewOnboardingLink = withEmail.https.onCall(async (data) => {
  const generic = { success: true, message: 'If this invite can be restarted, a new one time link is on its way to the email address on the invite. It can take a minute. Check spam too.' };
  let inviteId; let token;
  try { ({ inviteId, token } = parseInviteParam(data.invite)); } catch { return generic; }
  if (!/^[A-Za-z0-9]{10,40}$/.test(inviteId)) return generic;
  const ref = db.collection('onboardingInvites').doc(inviteId);
  const newToken = crypto.randomBytes(24).toString('base64url');
  let invite = null;
  let refusal = '';
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return;
    const inv = snap.data();
    // Only the holder of the latest link (used or not) may restart it.
    if (!inv.tokenHash || !safeEqual(sha256(token), inv.tokenHash)) return;
    if (['completed', 'completing', 'revoked', 'locked'].includes(inv.status)) { refusal = inv.status; return; }
    const count = inv.linkRequests || 0;
    const last = inv.lastLinkRequestAt ? inv.lastLinkRequestAt.toMillis() : 0;
    if (count >= MAX_LINK_REQUESTS) { refusal = 'limit'; return; }
    if (Date.now() - last < LINK_REQUEST_GAP_MS) { refusal = 'wait'; return; }
    tx.update(ref, {
      tokenHash: sha256(newToken),
      status: 'sent',
      sessionHash: '',
      codeHash: '',
      codeExpiresAt: null,
      sessionExpiresAt: null,
      codeSends: 0,
      codeAttempts: 0,
      expiresAt: Timestamp.fromDate(new Date(Date.now() + INVITE_TTL_DAYS * 86400000)),
      linkRequests: count + 1,
      lastLinkRequestAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    invite = inv;
  });
  if (refusal === 'wait') throw new HttpsError('resource-exhausted', 'Please wait a minute before asking for another link.');
  if (refusal === 'limit') throw new HttpsError('resource-exhausted', 'This invite has asked for a new link too many times. Please contact InnoVend at hello@innovend.net.');
  if (!invite) return generic;

  const link = inviteLink(inviteId, newToken);
  const fresh = { ...invite, linkDelivery: 'email' };
  try {
    await sendEmail(invite.email, 'Your new InnoVend setup link', inviteEmailHtml(fresh, link));
  } catch (e) {
    console.error('New link email failed', e);
  }
  await logActivity('invite_link_requested', `${invite.email} asked for a new one time link (${(invite.linkRequests || 0) + 1} of ${MAX_LINK_REQUESTS})`, { inviteId });
  notifyAdmins(`Invite restarted: ${invite.firstName} ${invite.lastName} - InnoVend`, 'Someone asked for a new setup link', [
    ['Person', `${invite.firstName} ${invite.lastName}`],
    ['Email', invite.email],
    ['Invited as', invite.kind === 'admin' ? 'Admin' : `Client at ${invite.businessName}`],
    ['Request', `${(invite.linkRequests || 0) + 1} of ${MAX_LINK_REQUESTS}`],
  ], '<p>The new link went only to the email above. If this was not them, cancel the invite in the Onboarding tab.</p>').catch(() => {});
  return generic;
});

/** Preview only. Safe for link scanners: it changes nothing. */
exports.getOnboardingInvite = functions.https.onCall(async (data) => {
  const { invite } = await loadInviteByParam(data.invite);
  requireUnopened(invite);
  return {
    kind: invite.kind || 'client',
    firstName: invite.firstName,
    businessName: invite.kind === 'admin' ? '' : invite.businessName,
    emailMasked: maskEmail(invite.email),
    expiresAt: invite.expiresAt.toDate().toISOString(),
  };
});

/** "Start setup": burns the link, opens a session tied to this tab and emails a fresh activation code. */
exports.startOnboardingSession = withEmail.https.onCall(async (data) => {
  const { ref, invite } = await loadInviteByParam(data.invite);
  const sessionToken = crypto.randomBytes(24).toString('base64url');
  const code = makeEmailCode();
  const now = Date.now();
  await db.runTransaction(async (tx) => {
    const fresh = (await tx.get(ref)).data();
    requireUnopened(fresh);
    tx.update(ref, {
      status: 'opened',
      openedAt: FieldValue.serverTimestamp(),
      sessionHash: sha256(sessionToken),
      sessionExpiresAt: Timestamp.fromDate(new Date(now + SESSION_TTL_MIN * 60000)),
      codeHash: sha256(code),
      codeExpiresAt: Timestamp.fromDate(new Date(now + CODE_TTL_MIN * 60000)),
      codeAttempts: 0,
      codeSends: 1,
      updatedAt: FieldValue.serverTimestamp(),
    });
  });
  try {
    await sendEmail(invite.email, `Your InnoVend activation code: ${code}`, codeEmailHtml(invite, code));
  } catch (e) {
    // Do not burn the link if we could not deliver the code.
    console.error('Activation code email failed', e);
    await ref.update({ status: 'sent', sessionHash: '', codeHash: '', updatedAt: FieldValue.serverTimestamp() });
    throw new HttpsError('unavailable', 'We could not email your activation code just now. Your link still works: please try again in a few minutes.');
  }
  await logActivity('invite_opened', `${invite.email} opened their one time setup link`, { inviteId: ref.id });
  return {
    sessionToken,
    kind: invite.kind || 'client',
    firstName: invite.firstName,
    businessName: invite.kind === 'admin' ? '' : invite.businessName,
    emailMasked: maskEmail(invite.email),
    codeMinutes: CODE_TTL_MIN,
    sessionMinutes: SESSION_TTL_MIN,
    attemptsLeft: MAX_CODE_ATTEMPTS,
    sendsLeft: MAX_CODE_SENDS - 1,
  };
});

/** Same tab only: email a new code (old one stops working). */
exports.resendOnboardingCode = withEmail.https.onCall(async (data) => {
  const { ref, invite } = await loadInviteByParam(data.invite);
  requireSession(invite, data.sessionToken);
  if (invite.status !== 'opened') throw new HttpsError('failed-precondition', 'Your code was already accepted.');
  if ((invite.codeSends || 0) >= MAX_CODE_SENDS) {
    throw new HttpsError('resource-exhausted', 'No more new codes for this link. Check your spam folder, or leave this page and tap "Email me a new link" to start again.');
  }
  const code = makeEmailCode();
  await ref.update({
    codeHash: sha256(code),
    codeExpiresAt: Timestamp.fromDate(new Date(Date.now() + CODE_TTL_MIN * 60000)),
    codeSends: FieldValue.increment(1),
    updatedAt: FieldValue.serverTimestamp(),
  });
  await sendEmail(invite.email, `Your InnoVend activation code: ${code}`, codeEmailHtml(invite, code));
  return { success: true, sendsLeft: MAX_CODE_SENDS - (invite.codeSends || 0) - 1 };
});

exports.verifyOnboardingCode = functions.https.onCall(async (data) => {
  const { ref, invite } = await loadInviteByParam(data.invite);
  requireSession(invite, data.sessionToken);
  if (invite.status !== 'verified') {
    await checkAccessCode(ref, invite, data.accessCode);
    await ref.update({ status: 'verified', codeHash: '', verifiedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
  }
  return {
    success: true,
    kind: invite.kind || 'client',
    email: invite.email,
    firstName: invite.firstName,
    lastName: invite.lastName,
    phone: invite.phone,
    title: invite.title || '',
    businessName: invite.kind === 'admin' ? '' : invite.businessName,
  };
});

exports.completeOnboarding = withEmail.https.onCall(async (data) => {
  const { ref, invite, inviteId } = await loadInviteByParam(data.invite);
  requireSession(invite, data.sessionToken);
  if (invite.status !== 'verified') throw new HttpsError('failed-precondition', 'Please enter your activation code first.');
  const isAdminInvite = invite.kind === 'admin';

  const password = String(data.password || '');
  if (password.length < 10 || !/[A-Za-z]/.test(password) || !/\d/.test(password) || !/[^A-Za-z0-9]/.test(password)) {
    throw new HttpsError('invalid-argument', 'Password must be at least 10 characters and include a letter, a number and a special character (like ! @ # $).');
  }
  if (data.acceptTerms !== true) throw new HttpsError('invalid-argument', 'Please accept the terms to continue.');

  const firstName = clean(data.firstName, 60) || invite.firstName;
  const lastName = clean(data.lastName, 60) || invite.lastName;
  const phone = (clean(data.phone, 30).replace(/\D/g, '') || invite.phone || '');
  if (phone && phone.length !== 10) throw new HttpsError('invalid-argument', 'Phone must be 10 digits.');

  // Claim the invite atomically so a double tap cannot create two accounts.
  await db.runTransaction(async (tx) => {
    const fresh = await tx.get(ref);
    const s = fresh.data().status;
    if (s !== 'verified') throw new HttpsError('already-exists', 'This invite is already being used.');
    tx.update(ref, { status: 'completing', updatedAt: FieldValue.serverTimestamp() });
  });

  let userRecord;
  try {
    userRecord = await auth.createUser({
      email: invite.email,
      password,
      displayName: `${firstName} ${lastName}`,
      emailVerified: true, // they reached this page through the link we emailed them
    });
  } catch (e) {
    await ref.update({ status: 'verified' });
    if (e.code === 'auth/email-already-exists') {
      throw new HttpsError('already-exists', 'An account with this email already exists. Please sign in, or contact InnoVend.');
    }
    if (e.code === 'auth/invalid-password' || e.code === 'auth/weak-password') {
      throw new HttpsError('invalid-argument', 'Please choose a stronger password.');
    }
    console.error('createUser failed', e);
    throw new HttpsError('internal', 'Could not create your account. Please try again.');
  }

  const batch = db.batch();
  batch.set(db.collection('users').doc(userRecord.uid), {
    uid: userRecord.uid,
    email: invite.email,
    firstName,
    lastName,
    phone,
    title: clean(data.title, 80) || invite.title || '',
    username: invite.email.split('@')[0],
    businessId: isAdminInvite ? null : invite.businessId,
    businessName: isAdminInvite ? null : invite.businessName,
    machineId: !isAdminInvite && invite.machineIds && invite.machineIds.length ? invite.machineIds[0] : null,
    role: isAdminInvite ? 'admin' : 'client',
    status: 'active',
    onboardedVia: inviteId,
    termsAcceptedAt: FieldValue.serverTimestamp(),
    preferences: { emailUpdates: data.emailUpdates !== false },
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });
  if (!isAdminInvite && invite.businessId) {
    const bizSnap = await db.collection('businesses').doc(invite.businessId).get();
    const biz = bizSnap.exists ? bizSnap.data() : {};
    batch.update(db.collection('businesses').doc(invite.businessId), {
      users: FieldValue.arrayUnion(userRecord.uid),
      // keep an existing primary contact when adding another person to the business
      primaryContactUserId: biz.primaryContactUserId || userRecord.uid,
      status: 'active',
      updatedAt: FieldValue.serverTimestamp(),
    });
  }
  for (const machineId of isAdminInvite ? [] : (invite.machineIds || [])) {
    batch.update(db.collection('machines').doc(machineId), {
      assignedUsers: FieldValue.arrayUnion(userRecord.uid),
      primaryContact: userRecord.uid,
      updatedAt: FieldValue.serverTimestamp(),
    });
  }
  batch.update(ref, {
    status: 'completed',
    completedAt: FieldValue.serverTimestamp(),
    uid: userRecord.uid,
    tokenHash: '',
    codeHash: '',
    sessionHash: '',
    updatedAt: FieldValue.serverTimestamp(),
  });
  await batch.commit();

  if (isAdminInvite) {
    await logActivity('admin_onboarded', `${firstName} ${lastName} finished admin setup`, { uid: userRecord.uid, inviteId });
    await Promise.allSettled([
      sendEmail(invite.email, 'Your InnoVend admin account is ready', layout(`Welcome, ${firstName}!`, `
        <p>Your InnoVend admin account is set up.</p>
        <p>To sign in, open the admin portal below and use <b>${esc(invite.email)}</b> with the password you just created. Each time, we also email you a 6 digit sign in code.</p>
        <p>Keep the admin portal address private. If you ever forget your password, use <b>Forgot Password</b> on the Log In screen at innovend.net.</p>`,
      { url: `${SITE_URL}/admin-access-secure-portal`, label: 'Open the admin portal' })),
      notifyAdmins(`Security: new admin account - InnoVend`, 'A new admin finished setup', [
        ['Admin', `${firstName} ${lastName}`],
        ['Email', invite.email],
        ['Invited by', invite.createdByName || ''],
      ], '<p>If you did not expect this, open the admin portal and change their role right away.</p>'),
    ]);
    return { success: true, email: invite.email, kind: 'admin' };
  }

  await logActivity('client_onboarded', `${firstName} ${lastName} (${invite.businessName}) finished onboarding`, { uid: userRecord.uid, inviteId, businessId: invite.businessId });

  // Emails are best effort; the account is already created.
  await Promise.allSettled([
    sendEmail(invite.email, 'Welcome to InnoVend', layout(`Welcome aboard, ${firstName}!`, `
      <p>Your InnoVend client portal for <b>${esc(invite.businessName)}</b> is set up.</p>
      <p>Sign in any time at <a href="${SITE_URL}">innovend.net</a> (tap <b>Log In</b> at the top) with <b>${esc(invite.email)}</b> and the password you just created.</p>
      <p><b>In your portal you can:</b></p>
      <ul style="padding-left:20px;">
        <li>See your machine details and status</li>
        <li>Request a restock, product change or service visit</li>
        <li>Report a problem (out of order, card reader, refunds)</li>
        <li>Update your contact info</li>
      </ul>
      <p>Questions? Just reply to this email.</p>`, { url: SITE_URL, label: 'Go to innovend.net' })),
    notifyAdmins(`Client onboarded: ${invite.businessName} - InnoVend`, 'A client finished onboarding', [
      ['Client', `${firstName} ${lastName}`],
      ['Business', invite.businessName],
      ['Email', invite.email],
      ['Phone', formatPhone(phone)],
      ['Machines', (await Promise.all((invite.machineIds || []).map(machineLabelById))).join(', ') || 'None linked yet'],
    ]),
  ]);

  return { success: true, email: invite.email, kind: 'client' };
});

// ---------------------------------------------------------------------------
// Notifications for every form
// ---------------------------------------------------------------------------

const REQUEST_TYPES = {
  restock: 'Restock request',
  product: 'Product request',
  issue: 'Problem with machine',
  refund: 'Refund request',
  service: 'Service visit',
  billing: 'Billing / contract question',
  other: 'Other',
};

exports.onNewClientRequest = withEmail.firestore
  .document('clientRequests/{requestId}')
  .onCreate(async (snap, context) => {
    const r = snap.data();
    const machineText = await machineLabelById(r.machineId);
    const typeLabel = REQUEST_TYPES[r.type] || 'Request';
    try {
      await notifyAdmins(`${r.urgency === 'urgent' ? 'URGENT ' : ''}${typeLabel}: ${r.businessName || 'client'} - InnoVend`, `New client portal request: ${typeLabel}`, [
        ['Business', r.businessName],
        ['From', `${r.userName || ''} (${r.userEmail || ''})`],
        ['Phone', formatPhone(r.userPhone)],
        ['Machine', machineText],
        ['Urgency', r.urgency],
        ['Subject', r.subject],
        ['Details', r.message],
      ]);
    } catch (e) {
      console.error('Admin notify (client request) failed', e);
    }
    try {
      if (isEmail(r.userEmail)) {
        await sendEmail(r.userEmail, `We got your request: ${typeLabel}`, layout('Request received', `
          <p>Hi ${esc(r.userName || '')},</p>
          <p>Thanks, we received your <b>${esc(typeLabel.toLowerCase())}</b>${machineText ? ` for machine <b>${esc(machineText)}</b>` : ''}. We usually respond within 3 business days${r.urgency === 'urgent' ? ', and urgent issues are handled first' : ''}.</p>
          ${rows([['Subject', r.subject], ['Details', r.message]])}
          <p>You can track it in your client portal.</p>`, { url: SITE_URL, label: 'Open my portal' }));
      }
    } catch (e) {
      console.error('Client confirmation failed', e);
    }
    await logActivity('client_request', `${typeLabel} from ${r.businessName || r.userEmail}`, { requestId: context.params.requestId });
    return null;
  });

/** When the admin changes a client request's status, tell the client. */
exports.onClientRequestUpdated = withEmail.firestore
  .document('clientRequests/{requestId}')
  .onUpdate(async (change) => {
    const before = change.before.data();
    const after = change.after.data();
    if (!isEmail(after.userEmail)) return null;
    const newReply = (after.adminReply || '').trim() && (after.adminReply || '').trim() !== (before.adminReply || '').trim();
    const newStatus = before.status !== after.status && ['in-progress', 'resolved', 'closed'].includes(after.status);
    if (!newReply && !newStatus) return null;
    const label = { 'in-progress': 'being worked on', resolved: 'resolved', closed: 'closed' }[after.status] || 'updated';
    const what = after.subject || REQUEST_TYPES[after.type] || 'request';
    const subject = newReply
      ? `InnoVend replied to your request: ${what}`
      : `Update on your InnoVend request: ${label}`;
    const title = newReply ? 'You have a reply from InnoVend' : `Your request is ${label}`;
    try {
      await sendEmail(after.userEmail, subject, layout(title, `
        <p>Hi ${esc(after.userName || '')},</p>
        <p>About your request "<b>${esc(what)}</b>"${newStatus || after.status ? ` (now <b>${esc(label)}</b>)` : ''}:</p>
        ${after.adminReply ? `<p style="background-color:#eef6fe;border-left:3px solid #1d6fd6;padding:12px 16px;border-radius:8px;">${esc(after.adminReply)}</p>` : ''}
        <p>You can see the full history in your portal. Reply to this email if you need anything else.</p>`,
      { url: `${SITE_URL}/?login=1`, label: 'View it in my portal' }));
    } catch (e) {
      console.error('Client status email failed', e);
    }
    return null;
  });

/** New portal account created through the old client code signup. */
// ---------------------------------------------------------------------------
// E-signature: a client signs a shared PDF in the portal
// ---------------------------------------------------------------------------

function easternTime(d) {
  return d.toLocaleString('en-US', { timeZone: 'America/New_York', dateStyle: 'long', timeStyle: 'long' });
}

/**
 * Client signs a document that an admin marked "needs signature".
 * Records typed name, time, IP, browser and a SHA-256 of the original PDF, then stores a signed
 * copy (original pages + a signature certificate page) in the vault and emails both sides.
 */
exports.signClientDocument = withEmail.https.onCall(async (data, context) => {
  if (!context.auth) throw new HttpsError('unauthenticated', 'Please sign in first.');
  const typedName = clean(data.typedName, 100);
  if (typedName.length < 3 || !/\s/.test(typedName)) throw new HttpsError('invalid-argument', 'Please type your full name (first and last).');
  if (data.agree !== true) throw new HttpsError('invalid-argument', 'Please tick the box to agree.');

  const userSnap = await db.collection('users').doc(context.auth.uid).get();
  const user = userSnap.exists ? userSnap.data() : null;
  if (!user || !user.businessId || user.status === 'disabled') throw new HttpsError('permission-denied', 'Your account is not linked to a business.');

  const ref = db.collection('clientDocuments').doc(clean(data.docId, 60));
  const snap = await ref.get();
  if (!snap.exists) throw new HttpsError('not-found', 'Document not found.');
  const d = snap.data();
  if (d.businessId !== user.businessId || !d.visibleToClient) throw new HttpsError('permission-denied', 'You cannot sign this document.');
  if (!d.signatureRequired) throw new HttpsError('failed-precondition', 'This document does not need a signature.');
  if (d.signatureStatus === 'signed') throw new HttpsError('already-exists', 'This document was already signed.');

  // Claim it so a double tap cannot sign twice.
  await db.runTransaction(async (tx) => {
    const fresh = (await tx.get(ref)).data();
    if (fresh.signatureStatus === 'signed' || fresh.signatureStatus === 'signing') throw new HttpsError('already-exists', 'This document is already being signed.');
    tx.update(ref, { signatureStatus: 'signing' });
  });

  try {
    const { PDFDocument, StandardFonts, rgb } = require('pdf-lib');
    let bucketName = '';
    try { bucketName = JSON.parse(process.env.FIREBASE_CONFIG || '{}').storageBucket || ''; } catch (e) { bucketName = ''; }
    const bucket = admin.storage().bucket(bucketName || 'innovend-980b3.firebasestorage.app');
    const [original] = await bucket.file(d.storagePath).download();
    const pdfHash = crypto.createHash('sha256').update(original).digest('hex');
    const now = new Date();
    const ip = (context.rawRequest && (context.rawRequest.headers['x-forwarded-for'] || '').split(',')[0].trim()) || (context.rawRequest && context.rawRequest.ip) || 'unknown';
    const userAgent = clean(context.rawRequest && context.rawRequest.headers['user-agent'], 300) || 'unknown';

    let pdf;
    let attached = true;
    try {
      pdf = await PDFDocument.load(original, { ignoreEncryption: true });
    } catch (e) {
      // Unreadable or unusual PDF: still issue a certificate (tied to the original by its hash).
      console.warn('Could not open original PDF, issuing certificate only', e.message);
      pdf = await PDFDocument.create();
      attached = false;
    }
    const page = pdf.addPage([612, 792]);
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
    const script = await pdf.embedFont(StandardFonts.TimesRomanItalic);
    let y = 730;
    const line = (text, opts = {}) => {
      const f = opts.bold ? bold : font;
      const size = opts.size || 11;
      const words = String(text).split(' ');
      let cur = '';
      const flush = () => { page.drawText(cur, { x: 60, y, size, font: f, color: rgb(0.1, 0.1, 0.15) }); y -= size + 6; cur = ''; };
      words.forEach((w) => { const next = cur ? `${cur} ${w}` : w; if (f.widthOfTextAtSize(next, size) > 490) flush(); cur = cur ? `${cur} ${w}` : w; });
      if (cur) flush();
    };
    line('Electronic Signature Certificate', { bold: true, size: 18 });
    y -= 6;
    line(`Document: ${d.title}`);
    line(`Business: ${d.businessName || ''}`);
    y -= 8;
    page.drawText(typedName, { x: 60, y: y - 10, size: 28, font: script, color: rgb(0.05, 0.15, 0.45) });
    y -= 50;
    page.drawLine({ start: { x: 60, y: y + 30 }, end: { x: 360, y: y + 30 }, thickness: 0.8, color: rgb(0.4, 0.4, 0.45) });
    line(`Signed by: ${typedName} (${user.email})`, { bold: true });
    line(`Signed on: ${easternTime(now)}`);
    line(`IP address: ${ip}`);
    line(`Browser: ${userAgent}`);
    line(`Original document SHA-256: ${pdfHash}`, { size: 9 });
    if (!attached) line(`The original file "${d.fileName || d.title}" is stored separately in the InnoVend portal and matches the hash above.`, { size: 9 });
    y -= 8;
    line(`By typing their name and selecting "Sign", the signer agreed to the document above and confirmed they are authorized to sign for ${d.businessName || 'the business'}. Signed electronically through the InnoVend client portal (innovend.net).`, { size: 10 });

    const signedBytes = await pdf.save();
    const signedPath = d.storagePath.replace(/\.pdf$/i, '') + `_signed_${now.getTime()}.pdf`;
    const token = crypto.randomUUID();
    await bucket.file(signedPath).save(Buffer.from(signedBytes), {
      contentType: 'application/pdf',
      metadata: { metadata: { firebaseStorageDownloadTokens: token } },
    });
    const url = `https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/${encodeURIComponent(signedPath)}?alt=media&token=${token}`;

    const signature = { typedName, uid: context.auth.uid, email: user.email, ip, userAgent, pdfSha256: pdfHash, signedAt: Timestamp.fromDate(now) };
    const signedRef = await db.collection('clientDocuments').add({
      businessId: d.businessId,
      businessName: d.businessName || '',
      title: `${d.title} (signed)`,
      category: 'agreement',
      visibleToClient: true,
      storagePath: signedPath,
      url,
      fileName: signedPath.split('/').pop(),
      size: signedBytes.length,
      signedFrom: ref.id,
      signature,
      uploadedBy: 'e-signature',
      uploadedAt: FieldValue.serverTimestamp(),
    });
    await ref.update({ signatureStatus: 'signed', signature, signedDocId: signedRef.id });
    await logActivity('document_signed', `${typedName} signed "${d.title}" for ${d.businessName}`, { docId: ref.id, signedDocId: signedRef.id, businessId: d.businessId });

    await Promise.allSettled([
      notifyAdmins(`Signed: ${d.title} - ${d.businessName} - InnoVend`, 'A client signed a document', [
        ['Document', d.title],
        ['Business', d.businessName],
        ['Signed by', `${typedName} (${user.email})`],
        ['When', easternTime(now)],
        ['IP address', ip],
      ], `<p><a href="${esc(url)}">Open the signed PDF</a>. It is also saved in the business's documents.</p>`),
      sendEmail(user.email, `Your signed copy: ${d.title}`, layout('Thanks for signing', `
        <p>Hi ${esc(user.firstName || '')},</p>
        <p>You signed <b>${esc(d.title)}</b> for <b>${esc(d.businessName || '')}</b> on ${esc(easternTime(now))}.</p>
        <p>Your signed copy is saved in your InnoVend portal under Documents.</p>`, { url, label: 'Download my signed copy' })),
    ]);
    return { success: true, url, signedDocId: signedRef.id };
  } catch (e) {
    await ref.update({ signatureStatus: 'awaiting' }).catch(() => {});
    if (e instanceof HttpsError) throw e;
    console.error('signClientDocument failed', e);
    throw new HttpsError('internal', 'We could not save your signature. Please try again in a minute.');
  }
});

/** Tell the client's portal users when a document is shared with them. */
exports.onClientDocumentShared = withEmail.firestore
  .document('clientDocuments/{docId}')
  .onWrite(async (change) => {
    const after = change.after.exists ? change.after.data() : null;
    const before = change.before.exists ? change.before.data() : null;
    if (!after || !after.visibleToClient || (before && before.visibleToClient) || after.signedFrom) return null;
    try {
      const users = await db.collection('users').where('businessId', '==', after.businessId).get();
      const to = users.docs.map((d) => d.data()).filter((u) => u.status !== 'disabled' && u.email && u.role !== 'admin').map((u) => u.email);
      if (!to.length) return null;
      await sendEmail(to, `New document in your InnoVend portal: ${after.title}`, layout('A new document is ready', `
        <p>We added <b>${esc(after.title)}</b> to the documents for <b>${esc(after.businessName || 'your business')}</b>.${after.signatureRequired ? ' <b>It needs your signature.</b> You can review and sign it right in the portal.' : ''}</p>
        <p>Sign in at innovend.net (tap <b>Log In</b>) to view or download it.</p>`, { url: `${SITE_URL}/?login=1`, label: 'Open my portal' }));
    } catch (e) {
      console.error('Document notice failed', e);
    }
    return null;
  });

exports.onNewUserProfile = withEmail.firestore
  .document('users/{uid}')
  .onCreate(async (snap) => {
    const u = snap.data();
    if (u.role === 'admin' || u.onboardedVia) return null; // onboarding sends its own notice
    try {
      await notifyAdmins(`New portal account: ${u.businessName || u.email} - InnoVend`, 'New client portal account', [
        ['Name', `${u.firstName || ''} ${u.lastName || ''}`],
        ['Email', u.email],
        ['Phone', formatPhone(u.phone)],
        ['Business', u.businessName],
        ['Signed up with code', u.clientCode],
      ], '<p>Link this person to a business and machine from the Clients tab so their portal shows the right info.</p>');
    } catch (e) {
      console.error('Admin notify (new user) failed', e);
    }
    await logActivity('account_created', `New portal account ${u.email}`, { uid: snap.id });
    return null;
  });

// Exposed for index.js so the older notification triggers share the same look.
// (non-enumerable so the Firebase CLI does not treat it as a function group)
Object.defineProperty(exports, '_helpers', {
  value: { esc, layout, rows, notifyAdmins, logActivity, formatPhone, sendEmail },
  enumerable: false,
});
