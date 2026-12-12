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

// No 0/O/1/I/L so codes are easy to read out over the phone.
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function makeAccessCode() {
  let out = '';
  const bytes = crypto.randomBytes(6);
  for (let i = 0; i < 6; i++) out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  return out;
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

/** Branded, mobile friendly email layout. `bodyHtml` must already be escaped. */
function layout(title, bodyHtml, button) {
  const btn = button
    ? `<p style="margin:28px 0;"><a href="${esc(button.url)}" style="background:#3b82f6;color:#ffffff;text-decoration:none;padding:14px 26px;border-radius:10px;font-weight:600;display:inline-block;">${esc(button.label)}</a></p>`
    : '';
  return `<!DOCTYPE html><html><body style="margin:0;background:#f1f5f9;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#0f172a;">
  <div style="max-width:560px;margin:0 auto;padding:24px 16px;">
    <div style="background:#0f172a;border-radius:14px 14px 0 0;padding:20px 24px;color:#ffffff;font-size:20px;font-weight:700;">InnoVend</div>
    <div style="background:#ffffff;border-radius:0 0 14px 14px;padding:28px 24px;line-height:1.55;font-size:15px;">
      <h2 style="margin:0 0 16px;font-size:20px;">${esc(title)}</h2>
      ${bodyHtml}
      ${btn}
    </div>
    <p style="color:#64748b;font-size:12px;text-align:center;margin-top:16px;">InnoVend LLC · Montgomery County, Maryland · <a href="${SITE_URL}" style="color:#64748b;">innovend.net</a></p>
  </div></body></html>`;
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
    throw new HttpsError('deadline-exceeded', 'This invite has expired. Please contact InnoVend and we will send a new one.');
  }
  return { ref, invite, inviteId };
}

async function checkAccessCode(ref, invite, accessCode) {
  if (safeEqual(sha256(normalizeCode(accessCode)), invite.codeHash || '')) return true;
  const attempts = (invite.codeAttempts || 0) + 1;
  const update = { codeAttempts: attempts, updatedAt: FieldValue.serverTimestamp() };
  if (attempts >= MAX_CODE_ATTEMPTS) update.status = 'locked';
  await ref.update(update);
  if (attempts >= MAX_CODE_ATTEMPTS) {
    await logActivity('invite_locked', `Invite for ${invite.email} locked after ${attempts} wrong access codes`, { inviteId: ref.id });
    notifyAdmins('Security: onboarding invite locked - InnoVend', 'Onboarding invite locked', [
      ['Client', `${invite.firstName} ${invite.lastName}`],
      ['Email', invite.email],
      ['Business', invite.businessName],
      ['Reason', `${attempts} wrong access codes`],
    ], '<p>If this was your client, open the admin portal and press <b>Resend</b> to issue a fresh link and code.</p>').catch(() => {});
    throw new HttpsError('permission-denied', 'Too many wrong codes. This invite is now locked. Please contact InnoVend for a new one.');
  }
  throw new HttpsError('permission-denied', `That access code is not right. ${MAX_CODE_ATTEMPTS - attempts} tries left.`);
}

function inviteEmailHtml(invite, link, codeInEmail, accessCode) {
  const codePart = codeInEmail
    ? `<p>Your access code is <b style="font-size:18px;letter-spacing:3px;">${esc(accessCode)}</b></p>`
    : '<p>For your security, Anay will text or call you with a <b>6 character access code</b>. You will need it to finish setup.</p>';
  const body = `
    <p>Hi ${esc(invite.firstName)},</p>
    <p>Welcome to InnoVend! We have set up a client portal for <b>${esc(invite.businessName)}</b>. In the portal you can see your machine details, request restocks or service, report an issue and keep your contact info up to date.</p>
    <p><b>Setting up takes about 2 minutes:</b></p>
    <ol style="padding-left:20px;">
      <li>Tap the button below.</li>
      <li>Enter your access code.</li>
      <li>Create a password and accept the terms.</li>
    </ol>
    ${codePart}
    <p style="color:#64748b;font-size:13px;">This link is just for you and expires in ${INVITE_TTL_DAYS} days. If you did not expect this email, you can ignore it.</p>`;
  return layout('Your InnoVend client portal is ready', body, { url: link, label: 'Set up my portal' });
}

function smsText(invite, accessCode) {
  return `Hi ${invite.firstName}, this is Anay from InnoVend. I just emailed you a link to set up your InnoVend client portal. Your access code is ${accessCode}. It expires in ${INVITE_TTL_DAYS} days.`;
}

// ---------------------------------------------------------------------------
// Admin: onboarding
// ---------------------------------------------------------------------------

exports.createOnboardingInvite = withEmail.https.onCall(async (data, context) => {
  const adminUser = await requireAdmin(context);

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
  const open = await db.collection('onboardingInvites')
    .where('email', '==', contact.email)
    .where('status', 'in', ['sent', 'opened', 'verified'])
    .limit(1).get();
  if (!open.empty) {
    throw new HttpsError('already-exists', 'There is already an open invite for this email. Use Resend on that invite instead.');
  }
  try {
    await auth.getUserByEmail(contact.email);
    throw new HttpsError('already-exists', 'This email already has a portal account. Link it to the business from the Clients tab instead.');
  } catch (e) {
    if (e instanceof HttpsError) throw e;
    // auth/user-not-found is the good case
  }

  // Business: link existing or create.
  let businessId = clean(data.businessId, 60);
  let businessName = clean(data.businessName, 120);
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
  const machineIds = [];
  if (data.machine && data.machine.add) {
    const m = data.machine;
    const machineId = clean(m.machineId, 40) || `VM${Date.now().toString().slice(-6)}${crypto.randomInt(100, 999)}`;
    const existing = await db.collection('machines').doc(machineId).get();
    if (existing.exists) throw new HttpsError('already-exists', `Machine ID ${machineId} already exists.`);
    await db.collection('machines').doc(machineId).set({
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

  const inviteRef = db.collection('onboardingInvites').doc();
  const token = crypto.randomBytes(24).toString('base64url');
  const accessCode = makeAccessCode();
  const codeInEmail = data.codeDelivery === 'email';
  const invite = {
    ...contact,
    businessId,
    businessName,
    machineIds,
    tokenHash: sha256(token),
    codeHash: sha256(accessCode),
    codeDelivery: codeInEmail ? 'email' : 'text',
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
    let html = inviteEmailHtml(invite, link, codeInEmail, accessCode);
    if (invite.personalNote) {
      html = html.replace('<p><b>Setting up', `<p style="background:#f1f5f9;border-left:4px solid #3b82f6;padding:10px 14px;border-radius:6px;">${esc(invite.personalNote)}</p><p><b>Setting up`);
    }
    await sendEmail(contact.email, `${businessName}: your InnoVend client portal invite`, html);
    emailSent = true;
  } catch (e) {
    console.error('Invite email failed', e);
    emailError = e.message;
  }
  await inviteRef.update({ emailStatus: emailSent ? 'sent' : 'failed', emailError: emailError || null });
  await logActivity('invite_created', `Onboarding invite sent to ${contact.firstName} ${contact.lastName} (${businessName})`, { inviteId: inviteRef.id, businessId });

  return {
    success: true,
    inviteId: inviteRef.id,
    businessId,
    machineIds,
    accessCode,
    link,
    emailSent,
    emailError: emailSent ? null : 'The invite was saved but the email did not send. Copy the link below and send it yourself, or press Resend later.',
    smsText: smsText(invite, accessCode),
    expiresAt: invite.expiresAt.toDate().toISOString(),
  };
});

exports.resendOnboardingInvite = withEmail.https.onCall(async (data, context) => {
  await requireAdmin(context);
  const ref = db.collection('onboardingInvites').doc(clean(data.inviteId, 60));
  const snap = await ref.get();
  if (!snap.exists) throw new HttpsError('not-found', 'Invite not found.');
  const invite = snap.data();
  if (invite.status === 'completed') throw new HttpsError('failed-precondition', 'This client already finished onboarding.');

  const token = crypto.randomBytes(24).toString('base64url');
  const accessCode = makeAccessCode();
  const codeInEmail = (data.codeDelivery || invite.codeDelivery) === 'email';
  const update = {
    tokenHash: sha256(token),
    codeHash: sha256(accessCode),
    codeDelivery: codeInEmail ? 'email' : 'text',
    codeAttempts: 0,
    status: 'sent',
    expiresAt: Timestamp.fromDate(new Date(Date.now() + INVITE_TTL_DAYS * 86400000)),
    sentCount: FieldValue.increment(1),
    updatedAt: FieldValue.serverTimestamp(),
  };
  await ref.update(update);
  const link = inviteLink(ref.id, token);
  let emailSent = false;
  try {
    await sendEmail(invite.email, `${invite.businessName}: your new InnoVend portal link`, inviteEmailHtml(invite, link, codeInEmail, accessCode));
    emailSent = true;
  } catch (e) {
    console.error('Resend invite email failed', e);
  }
  await ref.update({ emailStatus: emailSent ? 'sent' : 'failed' });
  await logActivity('invite_resent', `New invite link and code issued for ${invite.email}`, { inviteId: ref.id });
  return { success: true, accessCode, link, emailSent, smsText: smsText(invite, accessCode) };
});

exports.revokeOnboardingInvite = functions.https.onCall(async (data, context) => {
  await requireAdmin(context);
  const ref = db.collection('onboardingInvites').doc(clean(data.inviteId, 60));
  const snap = await ref.get();
  if (!snap.exists) throw new HttpsError('not-found', 'Invite not found.');
  if (snap.data().status === 'completed') throw new HttpsError('failed-precondition', 'Already completed. Disable the client account instead.');
  await ref.update({ status: 'revoked', tokenHash: '', codeHash: '', updatedAt: FieldValue.serverTimestamp() });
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

exports.getOnboardingInvite = functions.https.onCall(async (data) => {
  const { ref, invite } = await loadInviteByParam(data.invite);
  if (invite.status === 'sent') {
    await ref.update({ status: 'opened', openedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
  }
  return {
    firstName: invite.firstName,
    lastName: invite.lastName,
    businessName: invite.businessName,
    emailMasked: maskEmail(invite.email),
    phoneLast4: (invite.phone || '').slice(-4),
    codeDelivery: invite.codeDelivery,
    expiresAt: invite.expiresAt.toDate().toISOString(),
    attemptsLeft: MAX_CODE_ATTEMPTS - (invite.codeAttempts || 0),
  };
});

exports.verifyOnboardingCode = functions.https.onCall(async (data) => {
  const { ref, invite } = await loadInviteByParam(data.invite);
  await checkAccessCode(ref, invite, data.accessCode);
  if (invite.status !== 'verified') {
    await ref.update({ status: 'verified', verifiedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
  }
  return {
    success: true,
    email: invite.email,
    firstName: invite.firstName,
    lastName: invite.lastName,
    phone: invite.phone,
    title: invite.title || '',
    businessName: invite.businessName,
  };
});

exports.completeOnboarding = withEmail.https.onCall(async (data) => {
  const { ref, invite, inviteId } = await loadInviteByParam(data.invite);
  await checkAccessCode(ref, invite, data.accessCode);

  const password = String(data.password || '');
  if (password.length < 10 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    throw new HttpsError('invalid-argument', 'Password must be at least 10 characters and include a letter and a number.');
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
    if (s === 'completed' || s === 'completing') throw new HttpsError('already-exists', 'This invite is already being used.');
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
    businessId: invite.businessId,
    businessName: invite.businessName,
    machineId: invite.machineIds && invite.machineIds.length ? invite.machineIds[0] : null,
    role: 'client',
    status: 'active',
    onboardedVia: inviteId,
    termsAcceptedAt: FieldValue.serverTimestamp(),
    preferences: { emailUpdates: data.emailUpdates !== false },
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });
  batch.update(db.collection('businesses').doc(invite.businessId), {
    users: FieldValue.arrayUnion(userRecord.uid),
    primaryContactUserId: userRecord.uid,
    status: 'active',
    updatedAt: FieldValue.serverTimestamp(),
  });
  for (const machineId of invite.machineIds || []) {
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
    updatedAt: FieldValue.serverTimestamp(),
  });
  await batch.commit();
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
      ['Machines', (invite.machineIds || []).join(', ') || 'None linked yet'],
    ]),
  ]);

  return { success: true, email: invite.email };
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
    const typeLabel = REQUEST_TYPES[r.type] || 'Request';
    try {
      await notifyAdmins(`${r.urgency === 'urgent' ? 'URGENT ' : ''}${typeLabel}: ${r.businessName || 'client'} - InnoVend`, `New client portal request: ${typeLabel}`, [
        ['Business', r.businessName],
        ['From', `${r.userName || ''} (${r.userEmail || ''})`],
        ['Phone', formatPhone(r.userPhone)],
        ['Machine', r.machineId],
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
          <p>Thanks, we received your <b>${esc(typeLabel.toLowerCase())}</b>${r.machineId ? ` for machine <b>${esc(r.machineId)}</b>` : ''}. We usually respond within 1 business day${r.urgency === 'urgent' ? ', and urgent issues the same day' : ''}.</p>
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
    if (before.status === after.status || !isEmail(after.userEmail)) return null;
    if (!['in-progress', 'resolved'].includes(after.status)) return null;
    const label = after.status === 'resolved' ? 'resolved' : 'being worked on';
    try {
      await sendEmail(after.userEmail, `Update on your InnoVend request: ${label}`, layout(`Your request is ${label}`, `
        <p>Hi ${esc(after.userName || '')},</p>
        <p>Your request "<b>${esc(after.subject || REQUEST_TYPES[after.type] || 'request')}</b>" is now <b>${esc(label)}</b>.</p>
        ${after.adminReply ? `<p style="background:#f1f5f9;border-left:4px solid #3b82f6;padding:10px 14px;border-radius:6px;">${esc(after.adminReply)}</p>` : ''}
        <p>Reply to this email if you need anything else.</p>`, { url: SITE_URL, label: 'Open my portal' }));
    } catch (e) {
      console.error('Client status email failed', e);
    }
    return null;
  });

/** New portal account created through the old client code signup. */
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
