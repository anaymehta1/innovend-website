const functions = require('firebase-functions');
const admin = require('firebase-admin');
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
    const response = await fetch('https://api.resend.com/emails', {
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



// Generate random 6-digit code
function generateVerificationCode() {
  return Math.floor(100000 + Math.random() * 900000).toString();
}

// Verify Cloudflare Turnstile token
async function verifyTurnstileToken(token) {
  const TURNSTILE_SECRET_KEY = functions.config().turnstile?.secret_key;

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
    return false;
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
      // Provide specific error message about which field doesn't match
      let errorMessage = 'Your details do not match the client code on file. ';
      if (normalizedFirstName !== codeFirstName) {
        errorMessage += 'First name does not match. ';
      }
      if (normalizedLastName !== codeLastName) {
        errorMessage += 'Last name does not match. ';
      }
      if (normalizedEmail !== codeEmail) {
        errorMessage += 'Email does not match. ';
      }
      if (normalizedPhone !== codePhone) {
        errorMessage += 'Phone number does not match. ';
      }
      errorMessage += 'Please verify your details and try again.';

      throw new functions.https.HttpsError(
        'invalid-argument',
        errorMessage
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

    // Check if user is admin
    const userDoc = await db.collection('users').doc(context.auth.uid).get();
    if (!userDoc.exists || userDoc.data().role !== 'admin') {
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

    // Check if user is admin or updating their own profile
    const requestingUserDoc = await db.collection('users').doc(context.auth.uid).get();
    const isAdmin = requestingUserDoc.exists && requestingUserDoc.data().role === 'admin';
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

    if (firstName !== undefined) updateData.firstName = firstName.trim();
    if (lastName !== undefined) updateData.lastName = lastName.trim();
    if (phone !== undefined) updateData.phone = phone.replace(/\D/g, '');
    if (businessName !== undefined) updateData.businessName = businessName.trim();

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
        await auth.updateUser(userId, { email: email.toLowerCase().trim() });
        updateData.email = email.toLowerCase().trim();
      } catch (authError) {
        throw new functions.https.HttpsError(
          'internal',
          `Failed to update email: ${authError.message}`
        );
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
    const { email, reason } = data;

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
    const { email } = data;

    if (!email) {
      throw new functions.https.HttpsError('invalid-argument', 'Email is required');
    }

    const lockoutRef = db.collection('accountLockouts').doc(email.toLowerCase());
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
    const { email } = data;

    if (!email) {
      throw new functions.https.HttpsError('invalid-argument', 'Email is required');
    }

    const normalizedEmail = email.toLowerCase();
    const lockoutRef = db.collection('accountLockouts').doc(normalizedEmail);
    const lockoutDoc = await lockoutRef.get();

    let attemptCount = 1;
    let lockoutUntil = null;

    if (lockoutDoc.exists) {
      const data = lockoutDoc.data();
      attemptCount = (data.attemptCount || 0) + 1;

      // Check if already locked
      if (data.lockoutUntil && data.lockoutUntil.toDate() > new Date()) {
        return {
          isLocked: true,
          attemptCount,
          remainingAttempts: 0,
          lockoutUntil: data.lockoutUntil.toDate().toISOString()
        };
      }
    }

    // Lock account after 5 failed attempts for 48 hours
    if (attemptCount >= 5) {
      lockoutUntil = new Date(Date.now() + 48 * 60 * 60 * 1000); // 48 hours from now

      // Send email notification about lockout
      try {
        await sendEmail(
          normalizedEmail,
          'Account Locked - InnoVend',
          brandedEmail({
            preheader: 'Your InnoVend account was locked after 5 failed sign-in attempts.',
            title: 'Account Locked',
            bodyHtml: `
            <p>Your account has been locked due to 5 failed login attempts.</p>
            <p><strong>Lockout Duration:</strong> 48 hours</p>
            <p>To unlock your account immediately, please contact us at <a href="mailto:hello@innovend.net">hello@innovend.net</a> with a request for a temporary password.</p>
            <p>We take security seriously and this measure helps protect your account.</p>
            <p style="margin:0;">Best regards,<br>InnoVend Team</p>`
          }),
          'InnoVend - Account Locked\n\nYour account has been locked due to 5 failed login attempts.\nLockout duration: 48 hours.\n\nTo unlock your account immediately, contact hello@innovend.net with a request for a temporary password.\n\nBest regards,\nInnoVend Team'
        );
      } catch (emailError) {
        console.error('Failed to send lockout email:', emailError);
      }
    }

    await lockoutRef.set({
      email: normalizedEmail,
      attemptCount,
      lastAttempt: FieldValue.serverTimestamp(),
      lockoutUntil: lockoutUntil ? Timestamp.fromDate(lockoutUntil) : null
    });

    return {
      isLocked: attemptCount >= 5,
      attemptCount,
      remainingAttempts: Math.max(0, 5 - attemptCount),
      lockoutUntil: lockoutUntil ? lockoutUntil.toISOString() : null
    };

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

    const { email } = data;
    if (!email) {
      throw new functions.https.HttpsError('invalid-argument', 'Email is required');
    }

    const lockoutRef = db.collection('accountLockouts').doc(email.toLowerCase());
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
 * Cloud Function to generate and send 2FA code for admin login
 */
exports.sendAdmin2FACode = withEmail.https.onCall(async (data, context) => {
  try {
    const { turnstileToken } = data;
    const email = typeof data.email === 'string' ? data.email.trim() : data.email;

    // Verify Turnstile token first
    if (!turnstileToken) {
      throw new functions.https.HttpsError('invalid-argument', 'CAPTCHA verification required');
    }

    const isTurnstileValid = await verifyTurnstileToken(turnstileToken);
    if (!isTurnstileValid) {
      throw new functions.https.HttpsError('permission-denied', 'CAPTCHA verification failed');
    }

    if (!email) {
      throw new functions.https.HttpsError('invalid-argument', 'Email is required');
    }

    // Verify user exists and is admin
    let userDoc = await db.collection('users').where('email', '==', email.toLowerCase()).limit(1).get();
    if (userDoc.empty && email !== email.toLowerCase()) {
      userDoc = await db.collection('users').where('email', '==', email).limit(1).get();
    }

    if (userDoc.empty) {
      throw new functions.https.HttpsError('not-found', 'User not found');
    }

    const userData = userDoc.docs[0].data();
    if (userData.role !== 'admin') {
      throw new functions.https.HttpsError('permission-denied', 'Not an admin account');
    }

    // Generate 6-digit code
    const code = generateVerificationCode();
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes

    // Store code in Firestore
    await db.collection('twoFactorCodes').doc(email.toLowerCase()).set({
      code,
      email: email.toLowerCase(),
      expiresAt: Timestamp.fromDate(expiresAt),
      used: false,
      createdAt: FieldValue.serverTimestamp()
    });

    // Send email with 2FA code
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
 * Cloud Function to verify 2FA code for admin login
 */
exports.verifyAdmin2FACode = functions.https.onCall(async (data, context) => {
  try {
    const { code } = data;
    const email = typeof data.email === 'string' ? data.email.trim() : data.email;

    if (!email || !code) {
      throw new functions.https.HttpsError('invalid-argument', 'Email and code are required');
    }

    const codeRef = db.collection('twoFactorCodes').doc(email.toLowerCase());
    const codeDoc = await codeRef.get();

    if (!codeDoc.exists) {
      throw new functions.https.HttpsError('not-found', 'No verification code found');
    }

    const codeData = codeDoc.data();

    // Check if code was already used
    if (codeData.used) {
      throw new functions.https.HttpsError('failed-precondition', 'Code has already been used');
    }

    // Check if code expired
    if (codeData.expiresAt.toDate() < new Date()) {
      await codeRef.delete();
      throw new functions.https.HttpsError('deadline-exceeded', 'Code has expired');
    }

    // Verify code matches
    if (codeData.code !== code.trim()) {
      throw new functions.https.HttpsError('invalid-argument', 'Invalid verification code');
    }

    // Mark code as used
    await codeRef.update({ used: true });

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
 */
exports.sendPasswordResetEmail = withEmail.https.onCall(async (data, context) => {
  try {
    const { email, turnstileToken } = data;

    // Verify Turnstile token first
    if (!turnstileToken) {
      throw new functions.https.HttpsError('invalid-argument', 'CAPTCHA verification required');
    }

    const isTurnstileValid = await verifyTurnstileToken(turnstileToken);
    if (!isTurnstileValid) {
      throw new functions.https.HttpsError('permission-denied', 'CAPTCHA verification failed');
    }

    if (!email) {
      throw new functions.https.HttpsError('invalid-argument', 'Email is required');
    }

    const normalizedEmail = email.toLowerCase();

    // Check if user exists
    let userRecord;
    try {
      userRecord = await auth.getUserByEmail(normalizedEmail);
    } catch (error) {
      // Don't reveal if email exists or not for security
      return { success: true, message: 'If an account exists, a reset email has been sent' };
    }

    // Generate reset code
    const resetCode = generateVerificationCode();
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1 hour

    // Store reset code
    await db.collection('passwordResets').doc(normalizedEmail).set({
      email: normalizedEmail,
      resetCode,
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

    return {
      success: true,
      message: 'If an account exists, a reset email has been sent'
    };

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
    const { email, resetCode, newPassword } = data;

    if (!email || !resetCode || !newPassword) {
      throw new functions.https.HttpsError('invalid-argument', 'Email, code, and new password are required');
    }
    if (!isStrongPassword(newPassword)) {
      throw new functions.https.HttpsError('invalid-argument', PASSWORD_RULE_MSG);
    }

    const normalizedEmail = email.toLowerCase();
    const resetRef = db.collection('passwordResets').doc(normalizedEmail);
    const resetDoc = await resetRef.get();

    if (!resetDoc.exists) {
      throw new functions.https.HttpsError('not-found', 'No reset request found');
    }

    const resetData = resetDoc.data();

    // Check if code was already used
    if (resetData.used) {
      throw new functions.https.HttpsError('failed-precondition', 'Reset code has already been used');
    }

    // Check if code expired
    if (resetData.expiresAt.toDate() < new Date()) {
      await resetRef.delete();
      throw new functions.https.HttpsError('deadline-exceeded', 'Reset code has expired');
    }

    // Verify code matches
    if (resetData.resetCode !== resetCode.trim()) {
      throw new functions.https.HttpsError('invalid-argument', 'Invalid reset code');
    }

    // Update password in Firebase Auth
    let userRecord;
    try {
      userRecord = await auth.getUserByEmail(normalizedEmail);
      await auth.updateUser(userRecord.uid, {
        password: newPassword
      });
    } catch (error) {
      throw new functions.https.HttpsError('internal', 'Failed to update password');
    }

    // Mark reset code as used
    await resetRef.update({ used: true });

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

/**
 * Cloud Function to send service request confirmation email
 */
exports.sendServiceRequestConfirmation = withEmail.https.onCall(async (data, context) => {
  try {
    const { email, firstName, lastName, businessName } = data;

    if (!email) {
      throw new functions.https.HttpsError('invalid-argument', 'Email is required');
    }

    await sendEmail(
      email,
      'Service Request Received - InnoVend',
      brandedEmail({
        preheader: "We've received your service request. Here's what happens next.",
        title: 'Thank You for Your Interest!',
        bodyHtml: `
        <p>Dear ${escapeHtml(firstName)} ${escapeHtml(lastName)},</p>
        <p>We've received your service request for <strong>${escapeHtml(businessName)}</strong> and are excited to work with you!</p>
        <p style="margin:8px 0 8px 0;font-size:18px;font-weight:700;"><strong>What's Next?</strong></p>
        <ul>
          <li>Our team will review your request within 1-2 business days</li>
          <li>We'll contact you to discuss machine placement options</li>
          <li>We'll schedule a site visit to assess the best location</li>
        </ul>
        <p>In the meantime, if you have any questions, feel free to reach out to us at <a href="mailto:hello@innovend.net">hello@innovend.net</a> or call us.</p>
        <p style="margin:0;">Best regards,<br>The InnoVend Team</p>
        <p class="t-muted" style="margin:16px 0 0 0;color:#64748b;font-size:13px;">Serving North Potomac, Rockville, Gaithersburg &amp; Surrounding Areas</p>`
      }),
      `InnoVend LLC - Thank You for Your Interest!\n\nDear ${firstName || ''} ${lastName || ''},\n\nWe've received your service request for ${businessName || 'your business'} and are excited to work with you!\n\nWhat's Next?\n- Our team will review your request within 1-2 business days\n- We'll contact you to discuss machine placement options\n- We'll schedule a site visit to assess the best location\n\nQuestions? Reach us at hello@innovend.net.\n\nBest regards,\nThe InnoVend Team`
    );

    return { success: true };

  } catch (error) {
    console.error('Error sending service request confirmation:', error);
    // Don't throw - email failure shouldn't block request submission
    return { success: false };
  }
});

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
      await logActivity('feedback', `${f.type || 'Feedback'}: ${f.subject || ''}`, { feedbackId: context.params.feedbackId });
      return { success: true };
    } catch (error) {
      console.error('Error notifying admin of feedback:', error);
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

      if (recentFailures.size >= 3) {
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
exports.trackAnalytics = functions.https.onCall(async (data, context) => {
  try {
    const { page, section, sessionId, referrer, userAgent } = data;

    // Don't track admin views
    if (page && page.includes('/admin')) {
      return { success: true, tracked: false };
    }

    await db.collection('analytics').add({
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
    const { sessionId, page, section } = data;

    if (!sessionId) {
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
    const { sessionId } = data;

    if (!sessionId) {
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
