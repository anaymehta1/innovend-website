const functions = require('firebase-functions');
const admin = require('firebase-admin');
const crypto = require('crypto');
const { defineSecret } = require('firebase-functions/params');
const { escapeHtml, brandedEmail, codeBox, noticeBox, buildAdmin2FAEmail } = require('./emailTemplates');

// One password rule for every set/reset flow (mirrored in src/portal/ui.jsx passwordRules).
const isStrongPassword = (p) => typeof p === 'string' && p.length >= 10 && /[A-Za-z]/.test(p) && /\d/.test(p) && /[^A-Za-z0-9]/.test(p);
const PASSWORD_RULE_MSG = 'Password must be at least 10 characters and include a letter, a number and a special character (like ! @ # $).';

admin.initializeApp();

const db = admin.firestore();
const auth = admin.auth();
const { FieldValue, Timestamp } = require('firebase-admin/firestore');

// Client onboarding, client portal requests and shared notification helpers.
const onboarding = require('./onboarding');
Object.assign(exports, onboarding);

// Outreach email tracking and website live chat (outreachTrack, outreachAction, chatSend).
Object.assign(exports, require('./outreach'));

// Contract and document PDFs: opened only through fileDownload (fileDownload, stripFileLinks, secureContractFiles).
Object.assign(exports, require('./files'));

// Email is sent with Resend (https://resend.com). The API key is a Firebase secret:
//   firebase functions:secrets:set RESEND_API_KEY --project innovend-980b3
// Every function that sends email must list RESEND_API_KEY in runWith({ secrets }).
const RESEND_API_KEY = defineSecret('RESEND_API_KEY');
const EMAIL_FROM = 'InnoVend <hello@innovend.net>';
const withEmail = functions.runWith({ secrets: [RESEND_API_KEY] });

// Email helper function using Resend
async function sendEmail(to, subject, html, text) {
  let apiKey;
  try {
    apiKey = RESEND_API_KEY.value();
  } catch (e) {
    apiKey = '';
  }
  if (!apiKey) {
    console.error('Resend API key not configured');
    throw new Error('Email service not configured');
  }

  try {
    // RESEND_API_BASE lets the local emulator tests capture emails instead of sending them.
    const response = await fetch(`${process.env.RESEND_API_BASE || 'https://api.resend.com'}/emails`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        from: EMAIL_FROM,
        to: [to],
        reply_to: 'hello@innovend.net',
        subject,
        html,
        ...(text ? { text } : {})
      })
    });
    const body = await response.text();
    if (!response.ok) {
      throw new Error(`Resend send failed (HTTP ${response.status}): ${body}`);
    }
    console.log(`Email sent to ${to} (Resend id: ${JSON.parse(body).id})`);
    return JSON.parse(body);
  } catch (error) {
    console.error('Error sending email:', error);
    throw error;
  }
}



// Random 6 digit code from the OS CSPRNG (never Math.random for secrets).
function generateVerificationCode() {
  return String(crypto.randomInt(0, 1000000)).padStart(6, '0');
}

function sha256(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

function safeEqual(a, b) {
  const ab = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
}

// Trim and cap untrusted strings before they are stored.
function clean(value, max = 500) {
  if (value === undefined || value === null) return '';
  return String(value).trim().slice(0, max);
}

function normEmail(value) {
  return clean(value, 254).toLowerCase();
}

const MAX_CODE_TRIES = 3;
const MAX_LOGIN_FAILS = 3; // wrong passwords before a client account locks for 48 hours

/**
 * Admin rights need the admin role AND a finished email 2FA for this sign in session.
 * verifyAdmin2FACode stores the session's auth_time in the "a2f" custom claim; a fresh
 * password-only sign in has a different auth_time, so it is not an admin session.
 * (Same check as isAdmin() in firestore.rules and storage.rules.)
 */
function hasAdmin2FA(context) {
  const t = context.auth && context.auth.token;
  return !!t && Array.isArray(t.a2f) && t.a2f.includes(t.auth_time);
}

async function isVerifiedAdmin(context) {
  if (!context.auth || !hasAdmin2FA(context)) return false;
  const snap = await db.collection('users').doc(context.auth.uid).get();
  return snap.exists && snap.data().role === 'admin';
}

// Verify Cloudflare Turnstile token
async function verifyTurnstileToken(token, failOpen = false) {
  let TURNSTILE_SECRET_KEY = '';
  try { TURNSTILE_SECRET_KEY = functions.config().turnstile?.secret_key || ''; } catch (e) { TURNSTILE_SECRET_KEY = ''; }

  if (!TURNSTILE_SECRET_KEY) {
    console.warn('Turnstile secret key not configured - skipping verification');
    return true; // Skip verification if not configured
  }

  try {
    const fetch = (await import('node-fetch')).default;
    const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        secret: TURNSTILE_SECRET_KEY,
        response: token,
      }),
    });

    const data = await response.json();
    return data.success === true;
  } catch (error) {
    console.error('Turnstile verification error:', error);
    return failOpen === true;
  }
}

/**
 * Cloud Function to validate client code and create user account
 *
 * This function ensures client codes are validated server-side to prevent tampering.
 * It performs the following:
 * 1. Validates the client code exists and hasn't been used
 * 2. Verifies user details match the code (case-insensitive)
 * 3. Creates Firebase Auth account
 * 4. Marks code as used (atomic operation)
 * 5. Creates user profile in Firestore
 */
exports.validateAndCreateAccount = functions.https.onCall(async (data, context) => {
  try {
    // Extract data from request
    const {
      email,
      password,
      firstName,
      lastName,
      phone,
      username,
      clientCode,
      turnstileToken
    } = data;

    // Verify Turnstile token first
    if (!turnstileToken) {
      throw new functions.https.HttpsError(
        'invalid-argument',
        'CAPTCHA verification required'
      );
    }

    const isTurnstileValid = await verifyTurnstileToken(turnstileToken);
    if (!isTurnstileValid) {
      throw new functions.https.HttpsError(
        'permission-denied',
        'CAPTCHA verification failed. Please try again.'
      );
    }

    // Validate required fields
    if (!email || !password || !firstName || !lastName || !phone || !username || !clientCode) {
      throw new functions.https.HttpsError(
        'invalid-argument',
        'Missing required fields'
      );
    }
    if (!isStrongPassword(password)) {
      throw new functions.https.HttpsError('invalid-argument', PASSWORD_RULE_MSG);
    }

    // Normalize inputs for comparison
    const normalizedEmail = email.toLowerCase().trim();
    const normalizedFirstName = firstName.toLowerCase().trim();
    const normalizedLastName = lastName.toLowerCase().trim();
    const normalizedPhone = phone.replace(/\D/g, ''); // digits only
    const normalizedCode = clientCode.toUpperCase().trim();

    // Fetch client code document from Firestore
    const codeRef = db.collection('clientCodes').doc(normalizedCode);
    const codeDoc = await codeRef.get();

    // Check if code exists
    if (!codeDoc.exists) {
      throw new functions.https.HttpsError(
        'not-found',
        'Invalid client code. Please check your code and try again.'
      );
    }

    const codeData = codeDoc.data();

    // Check if code has already been used
    if (codeData.used === true) {
      throw new functions.https.HttpsError(
        'already-exists',
        'This client code has already been used.'
      );
    }

    // Check expiration if applicable
    if (codeData.expiresAt && codeData.expiresAt.toDate() < new Date()) {
      throw new functions.https.HttpsError(
        'failed-precondition',
        'This client code has expired. Please contact support.'
      );
    }

    // Normalize code data for comparison
    const codeFirstName = (codeData.firstName || '').toLowerCase().trim();
    const codeLastName = (codeData.lastName || '').toLowerCase().trim();
    const codeEmail = (codeData.email || '').toLowerCase().trim();
    const codePhone = (codeData.phone || '').replace(/\D/g, '');

    // Verify all details match
    const detailsMatch =
      normalizedFirstName === codeFirstName &&
      normalizedLastName === codeLastName &&
      normalizedEmail === codeEmail &&
      normalizedPhone === codePhone;

    if (!detailsMatch) {
      // One generic message: naming the wrong field would let someone holding a code
      // learn the name, email and phone on file one guess at a time.
      throw new functions.https.HttpsError(
        'invalid-argument',
        'Your details do not match the client code on file. Please check your name, email and phone number exactly as you gave them to InnoVend.'
      );
    }

    // All validations passed - create the account
    let userRecord;
    try {
      userRecord = await auth.createUser({
        email: email,
        password: password,
        displayName: `${firstName} ${lastName}`
      });
    } catch (authError) {
      if (authError.code === 'auth/email-already-exists') {
        throw new functions.https.HttpsError(
          'already-exists',
          'Email already registered. Would you like to log in instead?'
        );
      }
      throw new functions.https.HttpsError(
        'internal',
        `Failed to create account: ${authError.message}`
      );
    }

    // Use a batch write to ensure atomicity
    const batch = db.batch();

    // Mark client code as used
    batch.update(codeRef, {
      used: true,
      usedBy: userRecord.uid,
      usedAt: FieldValue.serverTimestamp()
    });

    // Create user profile in Firestore
    const userRef = db.collection('users').doc(userRecord.uid);
    batch.set(userRef, {
      uid: userRecord.uid,
      email: email,
      firstName: firstName,
      lastName: lastName,
      phone: phone,
      username: username,
      businessName: codeData.businessName || '',
      role: 'client',
      clientCode: normalizedCode,
      machineId: null,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp()
    });

    // Commit the batch
    await batch.commit();

    return {
      success: true,
      uid: userRecord.uid,
      message: 'Account created successfully!'
    };

  } catch (error) {
    console.error('Error in validateAndCreateAccount:', error);

    // Re-throw HttpsError as-is
    if (error instanceof functions.https.HttpsError) {
      throw error;
    }

    // Wrap any other errors
    throw new functions.https.HttpsError(
      'internal',
      'An unexpected error occurred. Please try again or contact support.'
    );
  }
});

/**
 * Cloud Function to create a new client code (Admin only)
 */
exports.createClientCode = functions.https.onCall(async (data, context) => {
  try {
    // Check if user is authenticated
    if (!context.auth) {
      throw new functions.https.HttpsError(
        'unauthenticated',
        'Must be authenticated to create client codes'
      );
    }

    // Check if user is a 2FA verified admin
    if (!(await isVerifiedAdmin(context))) {
      throw new functions.https.HttpsError(
        'permission-denied',
        'Only administrators can create client codes'
      );
    }

    const {
      code,
      firstName,
      lastName,
      email,
      phone,
      businessName,
      expiresAt
    } = data;

    // Validate required fields
    if (!code || !firstName || !lastName || !email || !phone) {
      throw new functions.https.HttpsError(
        'invalid-argument',
        'Missing required fields'
      );
    }

    const normalizedCode = code.toUpperCase().trim();

    // Check if code already exists
    const codeRef = db.collection('clientCodes').doc(normalizedCode);
    const existingCode = await codeRef.get();

    if (existingCode.exists) {
      throw new functions.https.HttpsError(
        'already-exists',
        'This client code already exists'
      );
    }

    // Create the client code
    await codeRef.set({
      code: normalizedCode,
      firstName: firstName.trim(),
      lastName: lastName.trim(),
      email: email.toLowerCase().trim(),
      phone: phone.replace(/\D/g, ''),
      businessName: businessName || '',
      used: false,
      usedBy: null,
      usedAt: null,
      expiresAt: expiresAt ? Timestamp.fromDate(new Date(expiresAt)) : null,
      createdAt: FieldValue.serverTimestamp(),
      createdBy: context.auth.uid
    });

    return {
      success: true,
      code: normalizedCode,
      message: 'Client code created successfully!'
    };

  } catch (error) {
    console.error('Error in createClientCode:', error);

    if (error instanceof functions.https.HttpsError) {
      throw error;
    }

    throw new functions.https.HttpsError(
      'internal',
      'An unexpected error occurred while creating client code'
    );
  }
});

/**
 * Cloud Function to update user profile (Admin or Self)
 */
exports.updateUserProfile = functions.https.onCall(async (data, context) => {
  try {
    // Check if user is authenticated
    if (!context.auth) {
      throw new functions.https.HttpsError(
        'unauthenticated',
        'Must be authenticated to update profile'
      );
    }

    const {
      userId,
      firstName,
      lastName,
      email,
      phone,
      businessName
    } = data;

    if (!userId) {
      throw new functions.https.HttpsError(
        'invalid-argument',
        'User ID is required'
      );
    }

    // Check if user is a 2FA verified admin or updating their own profile
    const isAdmin = await isVerifiedAdmin(context);
    const isSelf = context.auth.uid === userId;

    if (!isAdmin && !isSelf) {
      throw new functions.https.HttpsError(
        'permission-denied',
        'You can only update your own profile or must be an administrator'
      );
    }

    const userRef = db.collection('users').doc(userId);
    const userDoc = await userRef.get();

    if (!userDoc.exists) {
      throw new functions.https.HttpsError(
        'not-found',
        'User not found'
      );
    }

    // Prepare update data
    const updateData = {
      updatedAt: FieldValue.serverTimestamp()
    };

    if (firstName !== undefined) updateData.firstName = clean(firstName, 60);
    if (lastName !== undefined) updateData.lastName = clean(lastName, 60);
    if (phone !== undefined) updateData.phone = clean(phone, 30).replace(/\D/g, '').slice(0, 10);
    if (businessName !== undefined) {
      if (!isAdmin) throw new functions.https.HttpsError('permission-denied', 'Only InnoVend can change the business on an account.');
      updateData.businessName = clean(businessName, 120);
    }

    // Only admin can change email
    if (email !== undefined) {
      if (!isAdmin) {
        throw new functions.https.HttpsError(
          'permission-denied',
          'Only administrators can change email addresses'
        );
      }

      // Update email in Firebase Auth
      try {
        const nextEmail = normEmail(email);
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nextEmail)) {
          throw new functions.https.HttpsError('invalid-argument', 'Please enter a valid email address.');
        }
        await auth.updateUser(userId, { email: nextEmail });
        updateData.email = nextEmail;
      } catch (authError) {
        if (authError instanceof functions.https.HttpsError) throw authError;
        if (authError.code === 'auth/email-already-exists') {
          throw new functions.https.HttpsError('already-exists', 'Another account already uses that email.');
        }
        console.error('updateUserProfile email change failed', authError);
        throw new functions.https.HttpsError('internal', 'Could not change the email. Please try again.');
      }
    }

    // Update Firestore
    await userRef.update(updateData);

    return {
      success: true,
      message: 'Profile updated successfully!'
    };

  } catch (error) {
    console.error('Error in updateUserProfile:', error);

    if (error instanceof functions.https.HttpsError) {
      throw error;
    }

    throw new functions.https.HttpsError(
      'internal',
      'An unexpected error occurred while updating profile'
    );
  }
});

/**
 * Cloud Function to log failed admin login attempts
 */
exports.logFailedAdminLogin = functions.https.onCall(async (data, context) => {
  try {
    const email = normEmail(data && data.email);
    const reason = clean(data && data.reason, 200);

    await db.collection('failedAdminLogins').add({
      email: email || 'unknown',
      reason: reason || 'unauthorized',
      timestamp: FieldValue.serverTimestamp(),
      ipAddress: context.rawRequest?.ip || 'unknown'
    });

    return { success: true };

  } catch (error) {
    console.error('Error logging failed admin login:', error);
    // Don't throw error - just log it
    return { success: false };
  }
});

/**
 * Cloud Function to check account lockout status
 */
exports.checkAccountLockout = functions.https.onCall(async (data, context) => {
  try {
    const email = normEmail(data && data.email);

    if (!email || email.includes('/')) {
      throw new functions.https.HttpsError('invalid-argument', 'Email is required');
    }

    const lockoutRef = db.collection('accountLockouts').doc(email);
    const lockoutDoc = await lockoutRef.get();

    if (!lockoutDoc.exists) {
      return { isLocked: false, attemptCount: 0 };
    }

    const lockoutData = lockoutDoc.data();
    const now = new Date();
    const lockoutUntil = lockoutData.lockoutUntil?.toDate();

    // Check if lockout period has expired
    if (lockoutUntil && lockoutUntil > now) {
      const hoursRemaining = Math.ceil((lockoutUntil - now) / (1000 * 60 * 60));
      return {
        isLocked: true,
        lockoutUntil: lockoutUntil.toISOString(),
        hoursRemaining,
        attemptCount: lockoutData.attemptCount || 0
      };
    }

    // Lockout expired, reset
    if (lockoutUntil && lockoutUntil <= now) {
      await lockoutRef.delete();
      return { isLocked: false, attemptCount: 0 };
    }

    return {
      isLocked: false,
      attemptCount: lockoutData.attemptCount || 0
    };

  } catch (error) {
    console.error('Error checking account lockout:', error);
    if (error instanceof functions.https.HttpsError) {
      throw error;
    }
    throw new functions.https.HttpsError('internal', 'Failed to check account lockout');
  }
});

/**
 * Cloud Function to record failed login attempt and trigger lockout if needed
 */
exports.recordFailedLogin = withEmail.https.onCall(async (data, context) => {
  try {
    const email = normEmail(data && data.email);

    if (!email || email.includes('/')) {
      throw new functions.https.HttpsError('invalid-argument', 'Email is required');
    }

    // Without a fresh CAPTCHA token anyone could lock any customer out (and flood their
    // inbox with lockout emails) by calling this function in a loop.
    const turnstileOk = data && data.turnstileToken ? await verifyTurnstileToken(data.turnstileToken) : false;
    if (!turnstileOk) {
      throw new functions.https.HttpsError('permission-denied', 'CAPTCHA verification failed. Please try again.');
    }

    const lockoutRef = db.collection('accountLockouts').doc(email);
    const result = await db.runTransaction(async (tx) => {
      const lockoutDoc = await tx.get(lockoutRef);
      let attemptCount = 1;
      if (lockoutDoc.exists) {
        const prev = lockoutDoc.data();
        if (prev.lockoutUntil && prev.lockoutUntil.toDate() > new Date()) {
          return { isLocked: true, attemptCount: prev.attemptCount || MAX_LOGIN_FAILS, remainingAttempts: 0, lockoutUntil: prev.lockoutUntil.toDate().toISOString(), newlyLocked: false };
        }
        attemptCount = (prev.lockoutUntil ? 0 : (prev.attemptCount || 0)) + 1;
      }
      const lockoutUntil = attemptCount >= MAX_LOGIN_FAILS ? new Date(Date.now() + 48 * 60 * 60 * 1000) : null;
      tx.set(lockoutRef, {
        email,
        attemptCount,
        lastAttempt: FieldValue.serverTimestamp(),
        lockoutUntil: lockoutUntil ? Timestamp.fromDate(lockoutUntil) : null
      });
      return {
        isLocked: attemptCount >= MAX_LOGIN_FAILS,
        attemptCount,
        remainingAttempts: Math.max(0, MAX_LOGIN_FAILS - attemptCount),
        lockoutUntil: lockoutUntil ? lockoutUntil.toISOString() : null,
        newlyLocked: attemptCount === MAX_LOGIN_FAILS,
      };
    });

    // Lock account after 3 failed attempts for 48 hours (one email, when it locks).
    if (result.newlyLocked) {
      try {
        await sendEmail(
          email,
          'Account Locked - InnoVend',
          brandedEmail({
            preheader: 'Your InnoVend account was locked after 3 failed sign-in attempts.',
            title: 'Account Locked',
            bodyHtml: `
            <p>Your account has been locked due to 3 failed login attempts.</p>
            <p><strong>Lockout Duration:</strong> 48 hours</p>
            <p>To unlock your account sooner, use <strong>Forgot Password</strong> on the Log In screen at innovend.net, or contact us at <a href="mailto:hello@innovend.net">hello@innovend.net</a>.</p>
            <p>We take security seriously and this measure helps protect your account.</p>
            <p style="margin:0;">Best regards,<br>InnoVend Team</p>`
          }),
          'InnoVend - Account Locked\n\nYour account has been locked due to 3 failed login attempts.\nLockout duration: 48 hours.\n\nTo unlock it sooner, use Forgot Password on the Log In screen at innovend.net, or contact hello@innovend.net.\n\nBest regards,\nInnoVend Team'
        );
      } catch (emailError) {
        console.error('Failed to send lockout email:', emailError);
      }
    }

    delete result.newlyLocked;
    return result;

  } catch (error) {
    console.error('Error recording failed login:', error);
    if (error instanceof functions.https.HttpsError) {
      throw error;
    }
    throw new functions.https.HttpsError('internal', 'Failed to record login attempt');
  }
});

/**
 * Cloud Function to reset failed login attempts on successful login
 */
exports.resetFailedLoginAttempts = functions.https.onCall(async (data, context) => {
  try {
    if (!context.auth) {
      throw new functions.https.HttpsError('unauthenticated', 'Must be authenticated');
    }

    // Only the signed in person's own counter (it used to accept any email).
    const email = normEmail(context.auth.token.email);
    if (!email) {
      throw new functions.https.HttpsError('invalid-argument', 'Email is required');
    }

    const lockoutRef = db.collection('accountLockouts').doc(email);
    await lockoutRef.delete();

    return { success: true };

  } catch (error) {
    console.error('Error resetting failed login attempts:', error);
    if (error instanceof functions.https.HttpsError) {
      throw error;
    }
    throw new functions.https.HttpsError('internal', 'Failed to reset login attempts');
  }
});

/**
 * Admin sign in, step 2: email a 6 digit code.
 * The caller must already be signed in with the admin's password (Firebase checked it), so
 * this cannot be used to probe which emails are admins. The code is bound to this sign in
 * session (auth_time), stored only as a hash, expires in 10 minutes and allows 3 tries.
 */
exports.sendAdmin2FACode = withEmail.https.onCall(async (data, context) => {
  try {
    if (!context.auth) {
      throw new functions.https.HttpsError('unauthenticated', 'Please sign in with your admin email and password first.');
    }
    if (data && data.turnstileToken && !(await verifyTurnstileToken(data.turnstileToken))) {
      throw new functions.https.HttpsError('permission-denied', 'CAPTCHA verification failed');
    }

    const uid = context.auth.uid;
    const userSnap = await db.collection('users').doc(uid).get();
    if (!userSnap.exists || userSnap.data().role !== 'admin') {
      throw new functions.https.HttpsError('permission-denied', 'Not an admin account');
    }
    const email = normEmail(context.auth.token.email || userSnap.data().email);
    if (!email) throw new functions.https.HttpsError('failed-precondition', 'This admin account has no email address.');

    const ref = db.collection('twoFactorCodes').doc(uid);
    const code = generateVerificationCode();
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes
    await db.runTransaction(async (tx) => {
      const prev = await tx.get(ref);
      if (prev.exists) {
        const p = prev.data();
        const last = p.createdAt ? p.createdAt.toMillis() : 0;
        if (Date.now() - last < 30 * 1000) {
          throw new functions.https.HttpsError('resource-exhausted', 'Please wait 30 seconds before asking for another code.');
        }
      }
      tx.set(ref, {
        codeHash: sha256(code),
        uid,
        email,
        authTime: context.auth.token.auth_time,
        attempts: 0,
        expiresAt: Timestamp.fromDate(expiresAt),
        createdAt: FieldValue.serverTimestamp()
      });
    });

    const twoFAEmail = buildAdmin2FAEmail(code);
    await sendEmail(email, twoFAEmail.subject, twoFAEmail.html, twoFAEmail.text);

    return {
      success: true,
      message: 'Verification code sent to your email',
      expiresAt: expiresAt.toISOString()
    };

  } catch (error) {
    console.error('Error sending 2FA code:', error);
    if (error instanceof functions.https.HttpsError) {
      throw error;
    }
    throw new functions.https.HttpsError('internal', 'Failed to send verification code');
  }
});

/**
 * Admin sign in, step 3: check the code and mark THIS sign in session as 2FA verified
 * (custom claim "a2f" = recent verified auth_time values). The client then refreshes its
 * ID token, and only then do the Firestore/Storage rules and admin functions treat it as admin.
 */
exports.verifyAdmin2FACode = functions.https.onCall(async (data, context) => {
  try {
    if (!context.auth) {
      throw new functions.https.HttpsError('unauthenticated', 'Please sign in again.');
    }
    const code = clean(data && data.code, 12).replace(/\D/g, '');
    if (code.length !== 6) {
      throw new functions.https.HttpsError('invalid-argument', 'Enter the 6 digit code from your email.');
    }

    const uid = context.auth.uid;
    const ref = db.collection('twoFactorCodes').doc(uid);
    const outcome = await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) return 'missing';
      const c = snap.data();
      if (c.authTime !== context.auth.token.auth_time) return 'missing';
      if (!c.expiresAt || c.expiresAt.toDate() < new Date()) { tx.delete(ref); return 'expired'; }
      if (safeEqual(sha256(code), c.codeHash || '')) { tx.delete(ref); return 'ok'; }
      const attempts = (c.attempts || 0) + 1;
      if (attempts >= MAX_CODE_TRIES) { tx.delete(ref); return 'locked'; }
      tx.update(ref, { attempts });
      return `wrong:${MAX_CODE_TRIES - attempts}`;
    });

    if (outcome === 'missing') throw new functions.https.HttpsError('not-found', 'No active code for this sign in. Please request a new code.');
    if (outcome === 'expired') throw new functions.https.HttpsError('deadline-exceeded', 'Code has expired. Please request a new one.');
    if (outcome === 'locked') throw new functions.https.HttpsError('permission-denied', 'Too many wrong codes. Please request a new code.');
    if (outcome.startsWith('wrong:')) throw new functions.https.HttpsError('invalid-argument', `Invalid verification code. ${outcome.split(':')[1]} tries left.`);

    const userSnap = await db.collection('users').doc(uid).get();
    if (!userSnap.exists || userSnap.data().role !== 'admin') {
      throw new functions.https.HttpsError('permission-denied', 'Not an admin account');
    }
    const record = await auth.getUser(uid);
    const claims = record.customClaims || {};
    const prev = Array.isArray(claims.a2f) ? claims.a2f : [];
    const a2f = [context.auth.token.auth_time, ...prev.filter((t) => t !== context.auth.token.auth_time)].slice(0, 5);
    await auth.setCustomUserClaims(uid, { ...claims, a2f });

    return {
      success: true,
      message: '2FA verification successful'
    };

  } catch (error) {
    console.error('Error verifying 2FA code:', error);
    if (error instanceof functions.https.HttpsError) {
      throw error;
    }
    throw new functions.https.HttpsError('internal', 'Failed to verify code');
  }
});

/**
 * Cloud Function to send password reset email
 * The code is stored only as a hash, expires in 1 hour, allows 3 tries and can be
 * re-sent at most once a minute. The answer never says whether the email has an account.
 */
exports.sendPasswordResetEmail = withEmail.https.onCall(async (data, context) => {
  const generic = { success: true, message: 'If an account exists, a reset email has been sent' };
  try {
    const turnstileToken = data && data.turnstileToken;

    // Verify Turnstile token first
    if (!turnstileToken) {
      throw new functions.https.HttpsError('invalid-argument', 'CAPTCHA verification required');
    }

    const isTurnstileValid = await verifyTurnstileToken(turnstileToken);
    if (!isTurnstileValid) {
      throw new functions.https.HttpsError('permission-denied', 'CAPTCHA verification failed');
    }

    const normalizedEmail = normEmail(data && data.email);
    if (!normalizedEmail || normalizedEmail.includes('/')) {
      throw new functions.https.HttpsError('invalid-argument', 'Email is required');
    }

    // Check if user exists
    try {
      await auth.getUserByEmail(normalizedEmail);
    } catch (error) {
      // Don't reveal if email exists or not for security
      return generic;
    }

    const resetRef = db.collection('passwordResets').doc(normalizedEmail);
    const prev = await resetRef.get();
    if (prev.exists && prev.data().createdAt && Date.now() - prev.data().createdAt.toMillis() < 60 * 1000) {
      return generic; // one email a minute; the earlier code still works
    }

    // Generate reset code
    const resetCode = generateVerificationCode();
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1 hour

    // Store only a hash of the code
    await resetRef.set({
      email: normalizedEmail,
      codeHash: sha256(resetCode),
      attempts: 0,
      expiresAt: Timestamp.fromDate(expiresAt),
      used: false,
      createdAt: FieldValue.serverTimestamp()
    });

    // Send email
    await sendEmail(
      normalizedEmail,
      'Password Reset Request - InnoVend',
      brandedEmail({
        preheader: `Your InnoVend password reset code is ${resetCode}. It expires in 1 hour.`,
        title: 'Password Reset Request',
        bodyHtml: `
        <p>We received a request to reset your password. Your verification code is:</p>
        ${codeBox(resetCode)}
        <p><strong>This code will expire in 1 hour.</strong></p>
        <p>If you didn't request this, please ignore this email or contact us at <a href="mailto:hello@innovend.net">hello@innovend.net</a>.</p>
        <p style="margin:0;">Best regards,<br>InnoVend Team</p>`
      }),
      `InnoVend LLC - Password Reset Request\n\nWe received a request to reset your password. Your verification code is: ${resetCode}\n\nThis code will expire in 1 hour.\n\nIf you didn't request this, please ignore this email or contact us at hello@innovend.net.\n\nBest regards,\nInnoVend Team`
    );

    return generic;

  } catch (error) {
    console.error('Error sending password reset email:', error);
    if (error instanceof functions.https.HttpsError) {
      throw error;
    }
    throw new functions.https.HttpsError('internal', 'Failed to send reset email');
  }
});

/**
 * Cloud Function to verify reset code and update password
 */
exports.resetPasswordWithCode = withEmail.https.onCall(async (data, context) => {
  try {
    const email = data && data.email;
    const resetCode = clean(data && data.resetCode, 12).replace(/\D/g, '');
    const newPassword = data && data.newPassword;

    if (!email || !resetCode || !newPassword) {
      throw new functions.https.HttpsError('invalid-argument', 'Email, code, and new password are required');
    }
    if (!isStrongPassword(newPassword)) {
      throw new functions.https.HttpsError('invalid-argument', PASSWORD_RULE_MSG);
    }

    const normalizedEmail = normEmail(email);
    if (normalizedEmail.includes('/')) throw new functions.https.HttpsError('invalid-argument', 'Invalid reset code');
    const resetRef = db.collection('passwordResets').doc(normalizedEmail);

    // Check and burn the code atomically: 3 wrong tries kill it, so the 6 digit
    // code cannot be brute forced within its 1 hour window.
    const outcome = await db.runTransaction(async (tx) => {
      const snap = await tx.get(resetRef);
      if (!snap.exists) return 'missing';
      const r = snap.data();
      if (r.used) return 'used';
      if (!r.expiresAt || r.expiresAt.toDate() < new Date()) { tx.delete(resetRef); return 'expired'; }
      const ok = r.codeHash ? safeEqual(sha256(resetCode), r.codeHash) : safeEqual(resetCode, r.resetCode || '');
      if (ok) { tx.update(resetRef, { used: true, codeHash: '', resetCode: FieldValue.delete() }); return 'ok'; }
      const attempts = (r.attempts || 0) + 1;
      if (attempts >= MAX_CODE_TRIES) { tx.delete(resetRef); return 'locked'; }
      tx.update(resetRef, { attempts });
      return 'wrong';
    });

    if (outcome === 'missing') throw new functions.https.HttpsError('not-found', 'Invalid reset code. Please request a new one.');
    if (outcome === 'used') throw new functions.https.HttpsError('failed-precondition', 'Reset code has already been used');
    if (outcome === 'expired') throw new functions.https.HttpsError('deadline-exceeded', 'Reset code has expired');
    if (outcome === 'locked') throw new functions.https.HttpsError('deadline-exceeded', 'Too many wrong codes. This reset code has expired, please request a new one.');
    if (outcome === 'wrong') throw new functions.https.HttpsError('invalid-argument', 'Invalid reset code');

    // Update password in Firebase Auth
    let userRecord;
    try {
      userRecord = await auth.getUserByEmail(normalizedEmail);
      await auth.updateUser(userRecord.uid, {
        password: newPassword
      });
      // Sign the account out everywhere else.
      await auth.revokeRefreshTokens(userRecord.uid);
    } catch (error) {
      throw new functions.https.HttpsError('internal', 'Failed to update password');
    }

    // Clear any account lockouts
    await db.collection('accountLockouts').doc(normalizedEmail).delete();

    // Log password change for admin notification
    await db.collection('passwordChanges').add({
      email: normalizedEmail,
      userId: userRecord.uid,
      timestamp: FieldValue.serverTimestamp(),
      method: 'reset-with-code'
    });

    // Send confirmation email
    try {
      await sendEmail(
        normalizedEmail,
        'Password Successfully Reset - InnoVend',
        brandedEmail({
          preheader: 'Your InnoVend password was just changed.',
          title: 'Password Reset Successful',
          bodyHtml: `
          <p>Your password has been successfully reset.</p>
          <p style="margin:0;">Best regards,<br>InnoVend Team</p>
          ${noticeBox('<strong>Didn\'t make this change?</strong> Contact us immediately at <a href="mailto:hello@innovend.net">hello@innovend.net</a>.')}`
        }),
        'InnoVend LLC - Password Reset Successful\n\nYour password has been successfully reset.\n\nIf you did not make this change, please contact us immediately at hello@innovend.net.\n\nBest regards,\nInnoVend Team'
      );
    } catch (emailError) {
      console.error('Password reset confirmation email failed:', emailError);
    }

    return {
      success: true,
      message: 'Password reset successful'
    };

  } catch (error) {
    console.error('Error resetting password:', error);
    if (error instanceof functions.https.HttpsError) {
      throw error;
    }
    throw new functions.https.HttpsError('internal', 'Failed to reset password');
  }
});

function serviceRequestConfirmationEmail(r) {
  return {
    subject: 'Service Request Received - InnoVend',
    html: brandedEmail({
      preheader: "We've received your service request. Here's what happens next.",
      title: 'Thank You for Your Interest!',
      bodyHtml: `
      <p>Dear ${escapeHtml(r.firstName)} ${escapeHtml(r.lastName)},</p>
      <p>We've received your service request for <strong>${escapeHtml(r.businessName)}</strong> and are excited to work with you!</p>
      <p style="margin:8px 0 8px 0;font-size:18px;font-weight:700;"><strong>What's Next?</strong></p>
      <ul>
        <li>Our team will review your request within 3 business days</li>
        <li>We'll contact you to discuss machine placement options</li>
        <li>We'll schedule a site visit to assess the best location</li>
      </ul>
      <p>In the meantime, if you have any questions, feel free to reach out to us at <a href="mailto:hello@innovend.net">hello@innovend.net</a>.</p>
      <p style="margin:0;">Best regards,<br>The InnoVend Team</p>
      <p class="t-muted" style="margin:16px 0 0 0;color:#64748b;font-size:13px;">Serving North Potomac, Rockville, Gaithersburg &amp; Surrounding Areas</p>`
    }),
    text: `InnoVend LLC - Thank You for Your Interest!\n\nDear ${r.firstName || ''} ${r.lastName || ''},\n\nWe've received your service request for ${r.businessName || 'your business'} and are excited to work with you!\n\nWhat's Next?\n- Our team will review your request within 3 business days\n- We'll contact you to discuss machine placement options\n- We'll schedule a site visit to assess the best location\n\nQuestions? Reach us at hello@innovend.net.\n\nBest regards,\nThe InnoVend Team`,
  };
}

/**
 * Kept so older open tabs do not error. It no longer sends anything: it used to email
 * any address with any name on request (an open spam relay). The confirmation now goes
 * out from onNewServiceRequest after the CAPTCHA on the saved request is verified.
 */
exports.sendServiceRequestConfirmation = functions.https.onCall(async () => ({ success: true }));

/**
 * Firestore trigger: notify admins (Settings > Notifications in the admin portal)
 * when the public "Request Services" form is submitted.
 */
exports.onNewServiceRequest = withEmail.firestore
  .document('serviceRequests/{requestId}')
  .onCreate(async (snap, context) => {
    const { notifyAdmins, formatPhone, logActivity } = onboarding._helpers;
    try {
      const r = snap.data();
      // The public form carries a Cloudflare Turnstile token. Verify it once here, then drop it.
      // If Cloudflare itself cannot be reached, let the request through rather than lose a lead.
      const human = r.turnstileToken ? await verifyTurnstileToken(r.turnstileToken, true) : false;
      await snap.ref.update({ turnstileToken: FieldValue.delete(), captchaVerified: human, ...(human ? {} : { status: 'spam' }) });
      if (!human) {
        console.warn(`Service request ${context.params.requestId} failed CAPTCHA, marked as spam`);
        await logActivity('service_request_spam', `Blocked a service request that failed the CAPTCHA (${clean(r.email, 80)})`, { requestId: context.params.requestId });
        return { success: false };
      }
      const confirmTo = normEmail(r.email);
      if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(confirmTo)) {
        const conf = serviceRequestConfirmationEmail(r);
        sendEmail(confirmTo, conf.subject, conf.html, conf.text).catch((e) => console.error('Service request confirmation failed:', e));
      }
      const other = (v, o) => (v === 'Other' && o ? `Other: ${o}` : v);
      await notifyAdmins(
        `New service request: ${r.businessName || 'website'} - InnoVend`,
        'New service request from the website',
        [
          ['Business', r.businessName],
          ['Contact', `${r.firstName || ''} ${r.lastName || ''}`],
          ['Email', r.email],
          ['Phone', formatPhone(r.phone)],
          ['Address', [r.address, r.city, r.state, r.zip].filter(Boolean).join(', ')],
          ['Location type', other(r.locationType, r.locationTypeOther)],
          ['Has vending now', r.hasVending],
          ['People per day', r.dailyPeopleCount],
          ['Preferred contact', other(r.contactMethod, r.contactMethodOther)],
          ['Heard about us', r.hearAbout || r.howHeard],
          ['Referral', r.referral || r.referralName],
          ['Additional info', r.additionalInfo],
        ]
      );
      await logActivity('service_request', `Service request from ${r.businessName || r.email}`, { requestId: context.params.requestId });
      return { success: true };
    } catch (error) {
      console.error('Error notifying admin of service request:', error);
      return { success: false };
    }
  });

/**
 * Firestore trigger: notify admins when the feedback / bug report form is submitted.
 */
exports.onNewFeedback = withEmail.firestore
  .document('feedback/{feedbackId}')
  .onCreate(async (snap, context) => {
    const { notifyAdmins, logActivity } = onboarding._helpers;
    try {
      const f = snap.data();
      await notifyAdmins(
        `New ${f.type || 'feedback'} report - InnoVend`,
        `New ${f.type || 'feedback'} from the website`,
        [
          ['Type', f.type],
          ['Subject', f.subject],
          ['From', f.userEmail || f.contactEmail || 'Anonymous'],
          ['Page', f.url],
          ['Details', f.description],
        ]
      );
      await logActivity('feedback', `${f.type || 'Feedback'}: ${f.subject || String(f.description || '').slice(0, 60)}`, { feedbackId: context.params.feedbackId });
      return { success: true };
    } catch (error) {
      console.error('Error notifying admin of feedback:', error);
      return { success: false };
    }
  });

/**
 * Firestore trigger: the public refund form (QR code on machine signs, footer link).
 * Verifies the CAPTCHA, emails the customer a copy with their reference number, and emails admins.
 */
const REFUND_PROBLEMS = {
  'no-vend': 'Paid, but nothing came out', 'double-charge': 'Charged more than once', 'wrong-item': 'Got the wrong item',
  stuck: 'Item got stuck', 'bad-item': 'Item was damaged or expired', other: 'Something else',
};
const REFUND_PAYMENTS = { card: 'Credit or debit card', 'apple-pay': 'Apple Pay', 'google-pay': 'Google Pay', cash: 'Cash or coins' };
const refundWhen = (v) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(String(v || ''));
  if (!m) return String(v || '');
  const h = Number(m[4]);
  return `${Number(m[2])}/${Number(m[3])}/${m[1]} at ${((h + 11) % 12) + 1}:${m[5]} ${h < 12 ? 'AM' : 'PM'}`;
};

exports.onNewRefundRequest = withEmail.firestore
  .document('refundRequests/{requestId}')
  .onCreate(async (snap, context) => {
    const { notifyAdmins, formatPhone, logActivity } = onboarding._helpers;
    try {
      const r = snap.data();
      const code = context.params.requestId.slice(0, 6).toUpperCase();
      const human = r.turnstileToken ? await verifyTurnstileToken(r.turnstileToken, true) : false;
      await snap.ref.update({ turnstileToken: FieldValue.delete(), captchaVerified: human, code, ...(human ? {} : { status: 'spam' }) });
      if (!human) {
        await logActivity('refund_spam', `Blocked a refund request that failed the CAPTCHA (${clean(r.email, 80)})`, { requestId: context.params.requestId });
        return { success: false };
      }
      const rows = [
        ['Reference', code],
        ['What happened', REFUND_PROBLEMS[r.problem] || r.problem],
        ['Item', r.item],
        ['Amount', `$${r.amount}`],
        ['When', refundWhen(r.purchasedAt)],
        ['Paid with', `${REFUND_PAYMENTS[r.payment] || r.payment}${r.cardLast4 ? ` ending ${r.cardLast4}` : ''}`],
        ['Location', r.location],
        ['Machine ID', r.machineId],
      ];
      const to = normEmail(r.email);
      if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
        const list = rows.filter(([, v]) => v).map(([k, v]) => `<li><strong>${escapeHtml(k)}:</strong> ${escapeHtml(v)}</li>`).join('');
        const text = rows.filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join('\n');
        sendEmail(
          to,
          `Refund request ${code} received - InnoVend`,
          brandedEmail({
            preheader: `We got your refund request (reference ${code}).`,
            title: 'We got your refund request',
            bodyHtml: `
      <p>Hi ${escapeHtml(String(r.name || '').split(' ')[0])},</p>
      <p>Sorry about the trouble with our machine. We received your refund request and will reply within 3 business days.</p>
      <ul>${list}</ul>
      <p>If you have more photos or details, reply to this email or write to <a href="mailto:hello@innovend.net">hello@innovend.net</a> with reference <strong>${code}</strong>.</p>
      <p style="margin:0;">Thank you,<br>The InnoVend Team</p>`,
          }),
          `We got your refund request (reference ${code}).\n\nWe will reply within 3 business days.\n\n${text}\n\nMore photos or details? Email hello@innovend.net with reference ${code}.\n\nThe InnoVend Team`
        ).catch((e) => console.error('Refund confirmation failed:', e));
      }
      await notifyAdmins(
        `Refund request ${code}: $${r.amount} at ${clean(r.location, 60)} - InnoVend`,
        'New refund request',
        [
          ...rows,
          ['Name', r.name],
          ['Email', r.email],
          ['Phone', formatPhone(r.phone)],
          ['Details', r.details],
          ['Photos', r.photoCount ? `${r.photoCount} (open the Refunds tab in the admin portal)` : 'None'],
        ]
      );
      await logActivity('refund_request', `Refund request ${code}: $${r.amount} ${clean(r.item, 60)} at ${clean(r.location, 60)}`, { requestId: context.params.requestId });
      return { success: true };
    } catch (error) {
      console.error('Error handling refund request:', error);
      return { success: false };
    }
  });

/**
 * Firestore trigger: Log and notify on failed admin login attempts
 */
exports.onFailedAdminLogin = withEmail.firestore
  .document('failedAdminLogins/{loginId}')
  .onCreate(async (snap, context) => {
    try {
      const loginData = snap.data();
      const adminEmail = 'anay.mehta@innovend.net';

      // Only notify on suspicious patterns (multiple failures)
      const recentFailures = await db.collection('failedAdminLogins')
        .where('email', '==', loginData.email)
        .where('timestamp', '>', Timestamp.fromDate(new Date(Date.now() - 60 * 60 * 1000)))
        .get();

      // Alert at the 3rd failure in an hour and then every 10th, so a flood of fake
      // failures cannot flood the admin inbox.
      if (recentFailures.size === 3 || (recentFailures.size > 3 && recentFailures.size % 10 === 0)) {
        await sendEmail(
          adminEmail,
          'Security Alert: Multiple Failed Admin Login Attempts - InnoVend',
          brandedEmail({
            preheader: `${recentFailures.size} failed admin sign-in attempts in the last hour.`,
            title: 'Security alert',
            bodyHtml: `
            <p>Multiple failed admin login attempts were detected:</p>
            <p><strong>Email:</strong> ${escapeHtml(loginData.email || 'unknown')}<br>
            <strong>Reason:</strong> ${escapeHtml(loginData.reason || 'unauthorized')}<br>
            <strong>IP address:</strong> ${escapeHtml(loginData.ipAddress || 'unknown')}<br>
            <strong>Failed attempts (last hour):</strong> ${recentFailures.size}</p>
            ${noticeBox("<strong>If this wasn't you,</strong> please review your security settings immediately.")}`
          }),
          `InnoVend security alert\n\nMultiple failed admin login attempts detected.\nEmail: ${loginData.email || 'unknown'}\nReason: ${loginData.reason || 'unauthorized'}\nIP address: ${loginData.ipAddress || 'unknown'}\nFailed attempts (last hour): ${recentFailures.size}\n\nIf this wasn't you, please review your security settings immediately.`
        );
      }

      console.log('Failed admin login logged');
      return { success: true };
    } catch (error) {
      console.error('Error processing failed admin login:', error);
      return { success: false };
    }
  });

/**
 * Track page view analytics
 */
// Rough visitor location from Google's edge headers (city, state, country).
// Only these names are stored: never the IP address or coordinates.
function visitorGeo(context) {
  const h = (context && context.rawRequest && context.rawRequest.headers) || {};
  const pick = (name, max) => {
    const v = clean(h[name], max);
    return v && v !== '?' && v !== '??' && v.toLowerCase() !== 'zz' ? v : '';
  };
  const titleCase = (v) => v.replace(/\b\w/g, (c) => c.toUpperCase());
  const city = titleCase(pick('x-appengine-city', 80));
  const region = pick('x-appengine-region', 10).toUpperCase();
  const country = pick('x-appengine-country', 4).toUpperCase();
  return city || region || country ? { city, region, country } : {};
}

exports.trackAnalytics = functions.https.onCall(async (data, context) => {
  try {
    const page = clean(data && data.page, 200);
    const section = clean(data && data.section, 100);
    const sessionId = clean(data && data.sessionId, 80);
    const referrer = clean(data && data.referrer, 200);
    const userAgent = clean(data && data.userAgent, 300);

    // Don't track admin views
    if (page && page.includes('/admin')) {
      return { success: true, tracked: false };
    }

    await db.collection('analytics').add({
      ...visitorGeo(context),
      page: page || '/',
      section: section || 'unknown',
      sessionId: sessionId || 'anonymous',
      referrer: referrer || 'direct',
      userAgent: userAgent || 'unknown',
      timestamp: FieldValue.serverTimestamp(),
      date: new Date().toISOString().split('T')[0]
    });

    return { success: true, tracked: true };
  } catch (error) {
    console.error('Error tracking analytics:', error);
    return { success: false };
  }
});

/**
 * Update live viewer presence
 */
exports.updateLiveViewer = functions.https.onCall(async (data, context) => {
  try {
    const sessionId = clean(data && data.sessionId, 80);
    const page = clean(data && data.page, 200);
    const section = clean(data && data.section, 100);

    if (!/^session_[A-Za-z0-9_]{4,70}$/.test(sessionId)) {
      return { success: false, error: 'Session ID required' };
    }

    // Don't track admin pages
    if (page && page.includes('/admin')) {
      return { success: true, tracked: false };
    }

    const viewerRef = db.collection('liveViewers').doc(sessionId);
    await viewerRef.set({
      sessionId,
      page: page || '/',
      section: section || 'unknown',
      lastSeen: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp()
    }, { merge: true });

    return { success: true };
  } catch (error) {
    console.error('Error updating live viewer:', error);
    return { success: false };
  }
});

/**
 * Remove live viewer when they leave
 */
exports.removeLiveViewer = functions.https.onCall(async (data, context) => {
  try {
    const sessionId = clean(data && data.sessionId, 80);

    if (!/^session_[A-Za-z0-9_]{4,70}$/.test(sessionId)) {
      return { success: false, error: 'Session ID required' };
    }

    await db.collection('liveViewers').doc(sessionId).delete();
    return { success: true };
  } catch (error) {
    console.error('Error removing live viewer:', error);
    return { success: false };
  }
});

/**
 * Scheduled function: Clean up stale live viewers (runs every 5 minutes)
 */
exports.cleanupStaleLiveViewers = functions.pubsub
  .schedule('every 5 minutes')
  .onRun(async (context) => {
    try {
      const staleThreshold = new Date(Date.now() - 5 * 60 * 1000); // 5 minutes ago

      const staleViewers = await db.collection('liveViewers')
        .where('lastSeen', '<', Timestamp.fromDate(staleThreshold))
        .get();

      const batch = db.batch();
      staleViewers.forEach(doc => {
        batch.delete(doc.ref);
      });

      await batch.commit();
      console.log(`Cleaned up ${staleViewers.size} stale live viewers`);

      return null;
    } catch (error) {
      console.error('Error cleaning up stale viewers:', error);
      return null;
    }
  });
