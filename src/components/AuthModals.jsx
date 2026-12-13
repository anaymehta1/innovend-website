// Sign in, sign up, admin sign in (with emailed code) and password reset dialogs.
// These live at module scope on purpose: when they were declared inside App, every
// re-render of App created a brand new component type, so React threw the dialog away
// and rebuilt it (typed text, the CAPTCHA and the 2FA step could reset mid-way).
import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { isEmail } from '../utils/validate';
import { AlertTriangle, Check, CheckCircle2, Mail, ShieldCheck, X } from 'lucide-react';
import { doc, getDoc } from 'firebase/firestore';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { Turnstile } from '@marsidev/react-turnstile';
import { db } from '../services/firebase';
import { useAuth } from '../contexts/AuthContext';
import { busy } from './BusyOverlay';
import { PasswordStrengthIndicator } from './UIComponents';
import { isStrongPassword, PasswordChecklist, PASSWORD_RULE_TEXT } from '../portal/ui';

const TURNSTILE_SITE_KEY = import.meta.env.VITE_TURNSTILE_SITE_KEY;
const SUPPORT = 'hello@innovend.net';
const call = (name, data) => httpsCallable(getFunctions(), name)(data);

const inputCls = 'w-full rounded-lg border border-slate-700 bg-slate-800 px-4 py-3 text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none';
const primaryBtn = (enabled) => `w-full rounded-lg py-3 font-semibold transition ${enabled ? 'bg-cyan-400 text-slate-950 hover:bg-cyan-300' : 'cursor-not-allowed bg-slate-700 text-slate-400'}`;

// Open dialogs, newest last: Escape and the focus trap only act on the top one.
const openDialogs = [];

/** Shared dialog frame: labelled, closes on Escape and backdrop click, keeps focus inside. */
export function Dialog({ title, onClose, children, wide = false, testId }) {
  const titleId = useId();
  const panelRef = useRef(null);
  const closeRef = useRef(onClose);
  useLayoutEffect(() => { closeRef.current = onClose; });

  useEffect(() => {
    const me = {};
    openDialogs.push(me);
    const prevFocus = document.activeElement;
    const onKey = (e) => {
      if (openDialogs[openDialogs.length - 1] !== me) return;
      if (e.key === 'Escape') { e.stopPropagation(); closeRef.current(); }
      if (e.key === 'Tab' && panelRef.current) {
        const f = panelRef.current.querySelectorAll('button:not([disabled]), input:not([disabled]), select, textarea, a[href], [tabindex]:not([tabindex="-1"])');
        if (!f.length) return;
        const first = f[0]; const last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    if (panelRef.current && !panelRef.current.contains(document.activeElement)) {
      const auto = panelRef.current.querySelector('[autofocus], input, button');
      if (auto) auto.focus();
    }
    return () => {
      const i = openDialogs.indexOf(me);
      if (i >= 0) openDialogs.splice(i, 1);
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
      if (prevFocus && prevFocus.focus) prevFocus.focus();
    };
  }, []);

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/70 p-4 backdrop-blur-sm sm:items-center" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={panelRef} role="dialog" aria-modal="true" aria-labelledby={titleId} data-testid={testId} className={`my-8 flex max-h-[calc(100vh-4rem)] w-full flex-col rounded-2xl border border-white/10 bg-slate-900 text-white shadow-2xl ${wide ? 'max-w-2xl' : 'max-w-md'}`}>
        <div className="flex flex-shrink-0 items-center justify-between border-b border-white/10 px-6 py-5">
          <h2 id={titleId} className="text-xl font-bold">{title}</h2>
          <button type="button" onClick={onClose} className="rounded-lg p-1 text-slate-400 hover:bg-white/5 hover:text-white" aria-label="Close">
            <X className="h-6 w-6" />
          </button>
        </div>
        <div className="space-y-5 overflow-y-auto p-6">{children}</div>
      </div>
    </div>
  );
}

const Alert = ({ tone = 'error', children }) => {
  const tones = {
    error: 'border-red-500/30 bg-red-500/10 text-red-300',
    warn: 'border-amber-500/30 bg-amber-500/10 text-amber-200',
    ok: 'border-green-500/30 bg-green-500/10 text-green-300',
    info: 'border-cyan-400/30 bg-cyan-400/10 text-cyan-100',
  };
  return <div role={tone === 'error' ? 'alert' : 'status'} className={`rounded-lg border p-4 text-sm ${tones[tone]}`}>{children}</div>;
};

function Captcha({ onToken, captchaRef }) {
  return (
    <div className="flex justify-center">
      <Turnstile
        ref={captchaRef}
        siteKey={TURNSTILE_SITE_KEY}
        onSuccess={onToken}
        onError={() => onToken('')}
        onExpire={() => onToken('')}
        options={{ theme: 'dark' }}
      />
    </div>
  );
}

function Field({ label, error, hint, children, id }) {
  return (
    <div>
      <label htmlFor={id} className="mb-2 block text-sm font-medium text-slate-200">{label}</label>
      {children}
      {hint && <p className="mt-1 text-xs text-slate-400">{hint}</p>}
      {error && <p className="mt-1 text-xs text-red-400">{error}</p>}
    </div>
  );
}

const lockedText = (hours) => `This account is locked after too many failed attempts${hours ? ` for about ${hours} more hour${hours === 1 ? '' : 's'}` : ''}. Use Forgot Password to unlock it now, or email ${SUPPORT}.`;

/* ------------------------------------------------------------------ Client log in */
export function LoginModal({ onClose, onForgot, onSignup, onDone }) {
  const { signIn, signOut } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [locked, setLocked] = useState(null);
  const [attemptCount, setAttemptCount] = useState(0);
  const [token, setToken] = useState('');
  const captchaRef = useRef(null);
  const ids = { email: useId(), pw: useId() };

  const canSubmit = isEmail(email) && password && token && !locked && !isLoading;

  const checkLockout = async () => {
    if (!isEmail(email)) return;
    try {
      const { data } = await call('checkAccountLockout', { email });
      if (data.isLocked) { setLocked(data); setError(lockedText(data.hoursRemaining)); }
      else { setLocked(null); setAttemptCount(data.attemptCount || 0); }
    } catch { /* advisory only */ }
  };

  const freshCaptcha = () => { setToken(''); try { captchaRef.current?.reset(); } catch { /* widget not ready */ } };

  const handleLogin = async (e) => {
    e?.preventDefault();
    if (!canSubmit) return;
    setError('');
    setIsLoading(true);
    busy.show('Signing you in...', 1, 2);
    try {
      const lockoutPromise = call('checkAccountLockout', { email }).then((r) => r.data).catch(() => null);
      const [cred, lockout] = await Promise.all([signIn(email.trim(), password), lockoutPromise]);
      if (lockout?.isLocked) {
        await signOut();
        setLocked(lockout);
        setError(lockedText(lockout.hoursRemaining));
        return;
      }
      busy.show('Opening your portal...', 2, 2);
      const snap = await getDoc(doc(db, 'users', cred.user.uid));
      if (snap.exists() && snap.data().role === 'admin') {
        await signOut();
        setError('Admin accounts sign in through the admin portal link.');
        freshCaptcha();
        return;
      }
      call('resetFailedLoginAttempts', {}).catch(() => {});
      onDone('dashboard');
    } catch (err) {
      const tokenForRecord = token;
      freshCaptcha();
      if (err?.code === 'auth/network-request-failed') { setError('Network error. Please check your connection and try again.'); return; }
      if (err?.code === 'auth/too-many-requests') { setError('Too many attempts from this device. Please wait a few minutes, or use Forgot Password.'); return; }
      try {
        const { data } = await call('recordFailedLogin', { email, turnstileToken: tokenForRecord });
        if (data.isLocked) { setLocked(data); setError(lockedText(48)); }
        else {
          setAttemptCount(data.attemptCount);
          const left = data.remainingAttempts;
          setError(`Incorrect email or password. ${left} ${left === 1 ? 'try' : 'tries'} left before the account is locked.`);
        }
      } catch {
        setError('Incorrect email or password. Please try again.');
      }
    } finally {
      busy.hide();
      setIsLoading(false);
    }
  };

  return (
    <Dialog title="Client Log In" onClose={onClose} testId="login-modal">
      <form onSubmit={handleLogin} className="space-y-5" noValidate>
        {locked?.isLocked && (
          <Alert><div className="flex gap-2"><AlertTriangle className="mt-0.5 h-5 w-5 flex-shrink-0" /><div><p className="font-semibold">Account locked</p><p className="mt-1">{error}</p></div></div></Alert>
        )}
        {!locked && attemptCount > 0 && attemptCount < 5 && !error && (
          <Alert tone="warn">Failed attempts: {attemptCount} of 5.</Alert>
        )}
        {error && !locked && <Alert>{error}</Alert>}

        <Field label="Email address" id={ids.email}>
          <input id={ids.email} type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} onBlur={checkLockout} className={inputCls} placeholder="you@business.com" autoFocus />
        </Field>
        <div>
          <div className="mb-2 flex items-center justify-between">
            <label htmlFor={ids.pw} className="text-sm font-medium text-slate-200">Password</label>
            <button type="button" onClick={onForgot} className="text-xs font-medium text-cyan-300 hover:text-cyan-200">Forgot password?</button>
          </div>
          <input id={ids.pw} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className={inputCls} />
        </div>
        <Captcha onToken={setToken} captchaRef={captchaRef} />
        <button type="submit" disabled={!canSubmit} className={primaryBtn(canSubmit)} data-testid="login-submit">
          {locked?.isLocked ? 'Account Locked' : isLoading ? 'Signing in...' : 'Log In'}
        </button>
        <p className="text-center text-sm text-slate-400">
          Have a client code?{' '}
          <button type="button" onClick={onSignup} className="font-medium text-cyan-300 hover:underline">Create your account</button>
        </p>
      </form>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ Sign up with client code */
export function SignupModal({ onClose, onLogin, onDone }) {
  const { signIn } = useAuth();
  const [d, setD] = useState({ firstName: '', lastName: '', email: '', phone: '', username: '', password: '', confirmPassword: '', clientCode: '' });
  const [errors, setErrors] = useState({});
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [token, setToken] = useState('');
  const captchaRef = useRef(null);
  const set = (k) => (e) => setD((p) => ({ ...p, [k]: e.target.value }));
  const id = useId();
  const fid = (k) => `${id}-${k}`;

  const match = d.confirmPassword ? d.password === d.confirmPassword : null;
  const allFilled = Object.values(d).every((v) => String(v).trim());
  const canSubmit = allFilled && match && token && !isLoading;

  const validate = () => {
    const e = {};
    if (!d.firstName.trim()) e.firstName = 'First name is required';
    if (!d.lastName.trim()) e.lastName = 'Last name is required';
    if (!isEmail(d.email)) e.email = 'Please enter a valid email address';
    if (d.phone.length !== 10) e.phone = 'Must be exactly 10 digits';
    if (!d.username.trim()) e.username = 'Username is required';
    if (!isStrongPassword(d.password)) e.password = PASSWORD_RULE_TEXT;
    if (d.password !== d.confirmPassword) e.confirmPassword = 'Passwords do not match';
    if (!d.clientCode.trim()) e.clientCode = 'Client code is required';
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const handleSignup = async (ev) => {
    ev?.preventDefault();
    if (!canSubmit || !validate()) return;
    setError('');
    setIsLoading(true);
    busy.show('Creating your account...');
    try {
      const { data } = await call('validateAndCreateAccount', {
        email: d.email.trim(), password: d.password, firstName: d.firstName.trim(), lastName: d.lastName.trim(),
        phone: d.phone, username: d.username.trim(), clientCode: d.clientCode.trim(), turnstileToken: token,
      });
      if (data?.success) {
        await signIn(d.email.trim(), d.password);
        onDone('dashboard');
      }
    } catch (err) {
      setToken('');
      try { captchaRef.current?.reset(); } catch { /* ignore */ }
      const byCode = {
        'functions/not-found': 'That client code was not found. Please check it and try again.',
        'functions/already-exists': err.message || 'This client code was already used, or the email already has an account.',
        'functions/invalid-argument': err.message || 'Your details do not match the client code on file.',
        'functions/failed-precondition': err.message || 'This client code has expired. Please contact us.',
      };
      setError(byCode[err?.code] || `Sign up failed. Please try again or email ${SUPPORT}.`);
    } finally {
      busy.hide();
      setIsLoading(false);
    }
  };

  const text = (k, label, props = {}) => (
    <Field label={label} id={fid(k)} error={errors[k]} hint={props.hint}>
      <input id={fid(k)} value={d[k]} onChange={props.onChange || set(k)} className={`${inputCls} ${errors[k] ? 'border-red-500' : ''} ${props.className || ''}`} type={props.type || 'text'} autoComplete={props.autoComplete} maxLength={props.maxLength} inputMode={props.inputMode} onPaste={props.onPaste} />
    </Field>
  );

  return (
    <Dialog title="Create Your Account" onClose={onClose} wide testId="signup-modal">
      <form onSubmit={handleSignup} className="space-y-5" noValidate>
        {error && <Alert>{error}</Alert>}
        <Alert tone="info">
          You need the client code we sent you. Your name and email must match what we have on file, and each code works once.
        </Alert>
        <div className="grid gap-4 md:grid-cols-2">
          {text('firstName', 'First name', { autoComplete: 'given-name' })}
          {text('lastName', 'Last name', { autoComplete: 'family-name' })}
        </div>
        {text('email', 'Email address', { type: 'email', autoComplete: 'email' })}
        {text('phone', 'Phone number', { type: 'tel', inputMode: 'numeric', autoComplete: 'tel-national', hint: '10 digits', onChange: (e) => setD((p) => ({ ...p, phone: e.target.value.replace(/\D/g, '').slice(0, 10) })) })}
        {text('username', 'Username', { autoComplete: 'username' })}
        <div>
          {text('password', 'Password', { type: 'password', autoComplete: 'new-password' })}
          <PasswordChecklist password={d.password} />
          <PasswordStrengthIndicator password={d.password} />
        </div>
        <div>
          {text('confirmPassword', 'Confirm password', { type: 'password', autoComplete: 'new-password' })}
          {match !== null && (
            <p className={`mt-2 flex items-center gap-2 text-sm ${match ? 'text-green-400' : 'text-red-400'}`}>
              {match ? <Check className="h-4 w-4" /> : <X className="h-4 w-4" />} {match ? 'Passwords match' : 'Passwords do not match'}
            </p>
          )}
        </div>
        {text('clientCode', 'Client code', { className: 'font-mono uppercase', hint: 'The code InnoVend gave you', onChange: (e) => setD((p) => ({ ...p, clientCode: e.target.value.toUpperCase() })) })}
        <Captcha onToken={setToken} captchaRef={captchaRef} />
        <button type="submit" disabled={!canSubmit} className={primaryBtn(canSubmit)}>{isLoading ? 'Creating account...' : 'Create Account'}</button>
        <p className="text-center text-sm text-slate-400">
          Already have an account?{' '}
          <button type="button" onClick={onLogin} className="font-medium text-cyan-300 hover:underline">Log in</button>
        </p>
      </form>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ Admin log in + emailed code */
// Step 1: password sign in (Firebase checks it) and the account must have the admin role.
// Step 2: a 6 digit code is emailed; the server only grants admin rights to THIS sign in
// once the code is accepted (custom claim), so a stolen password alone gets nothing.
export function AdminLoginModal({ onClose, onDone }) {
  const { signIn, signOut, refreshAdmin2FA } = useAuth();
  const [step, setStep] = useState(1);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [token, setToken] = useState('');
  const captchaRef = useRef(null);
  const verifiedRef = useRef(false);
  const ids = { email: useId(), pw: useId(), code: useId() };

  const canSend = isEmail(email) && password && token && !isLoading;
  const canVerify = code.length === 6 && !isLoading;

  const close = async () => {
    // Leaving half way: drop the password-only session so it is never left signed in.
    if (!verifiedRef.current && step === 2) { try { await signOut(); } catch { /* ignore */ } }
    onClose();
  };

  const logFail = (reason) => call('logFailedAdminLogin', { email, reason }).catch(() => {});

  const handleSend = async (e) => {
    e?.preventDefault();
    if (!canSend) return;
    setError(''); setNotice('');
    setIsLoading(true);
    busy.show('Checking your login and sending your code...');
    let signedIn = false;
    try {
      const cred = await signIn(email.trim(), password);
      signedIn = true;
      const snap = await getDoc(doc(db, 'users', cred.user.uid));
      if (!snap.exists() || snap.data().role !== 'admin') {
        await signOut(); signedIn = false;
        logFail('Not an admin account');
        setError('This account does not have admin access.');
        return;
      }
      await call('sendAdmin2FACode', { turnstileToken: token });
      setStep(2);
      setNotice('We emailed a 6 digit code to the admin address. It expires in 10 minutes.');
    } catch (err) {
      if (signedIn) { try { await signOut(); } catch { /* ignore */ } }
      const wrongPw = err?.code === 'auth/wrong-password' || err?.code === 'auth/invalid-credential' || err?.code === 'auth/user-not-found';
      logFail(wrongPw ? 'Wrong email or password' : (err?.message || 'Unknown error').slice(0, 150));
      if (wrongPw) setError('Incorrect email or password.');
      else if (err?.code === 'auth/too-many-requests') setError('Too many attempts. Please wait a few minutes and try again.');
      else if (String(err?.message).includes('CAPTCHA')) setError('CAPTCHA check failed. Please try again.');
      else setError('Admin login failed. Please try again.');
    } finally {
      setToken('');
      try { captchaRef.current?.reset(); } catch { /* ignore */ }
      busy.hide();
      setIsLoading(false);
    }
  };

  const handleResend = async () => {
    setError(''); setNotice('');
    setIsLoading(true);
    try {
      await call('sendAdmin2FACode', {});
      setCode('');
      setNotice('A new code is on its way.');
    } catch (err) {
      setError(err?.message || 'Could not send a new code. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleVerify = async (e) => {
    e?.preventDefault();
    if (!canVerify) return;
    setError(''); setNotice('');
    setIsLoading(true);
    busy.show('Verifying your code...');
    try {
      await call('verifyAdmin2FACode', { code });
      const ok = await refreshAdmin2FA();
      if (!ok) throw new Error('The code was accepted but the session did not update. Please try again.');
      verifiedRef.current = true;
      onDone('admin');
    } catch (err) {
      logFail(`Failed 2FA verification: ${err?.message || 'unknown'}`.slice(0, 190));
      setCode('');
      setError(err?.message?.replace(/^.*?:\s*/, '') || 'Verification failed. Please try again.');
    } finally {
      busy.hide();
      setIsLoading(false);
    }
  };

  return (
    <Dialog title="Admin Log In" onClose={close} testId="admin-login-modal">
      <Alert tone="warn"><span className="flex items-center gap-2"><ShieldCheck className="h-4 w-4 flex-shrink-0" /> Admin access only. A code sent to your email is required. Attempts are logged.</span></Alert>
      {error && <Alert>{error}</Alert>}
      {notice && <Alert tone="info"><span className="flex items-center gap-2"><Mail className="h-4 w-4 flex-shrink-0" /> {notice}</span></Alert>}

      {step === 1 ? (
        <form onSubmit={handleSend} className="space-y-5" noValidate>
          <Field label="Admin email" id={ids.email}>
            <input id={ids.email} type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} autoFocus />
          </Field>
          <Field label="Password" id={ids.pw}>
            <input id={ids.pw} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className={inputCls} />
          </Field>
          <Captcha onToken={setToken} captchaRef={captchaRef} />
          <button type="submit" disabled={!canSend} className={primaryBtn(canSend)} data-testid="admin-send-code">{isLoading ? 'Checking...' : 'Send Code'}</button>
        </form>
      ) : (
        <form onSubmit={handleVerify} className="space-y-5" noValidate>
          <Field label="6 digit code" id={ids.code}>
            <input
              id={ids.code}
              inputMode="numeric"
              autoComplete="one-time-code"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              className={`${inputCls} text-center font-mono text-2xl tracking-[0.5em]`}
              placeholder="000000"
              autoFocus
              data-testid="admin-code"
            />
          </Field>
          <button type="submit" disabled={!canVerify} className={primaryBtn(canVerify)} data-testid="admin-verify">{isLoading ? 'Verifying...' : 'Verify and Log In'}</button>
          <div className="flex items-center justify-between text-sm">
            <button type="button" onClick={handleResend} disabled={isLoading} className="text-cyan-300 hover:text-cyan-200 disabled:opacity-50">Send a new code</button>
            <button type="button" onClick={close} className="text-slate-400 hover:text-white">Cancel</button>
          </div>
        </form>
      )}
    </Dialog>
  );
}

/* ------------------------------------------------------------------ Forgot password */
export function ForgotPasswordModal({ onClose, onBackToLogin }) {
  const [step, setStep] = useState(1);
  const [email, setEmail] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [token, setToken] = useState('');
  const captchaRef = useRef(null);
  const ids = { email: useId(), code: useId(), pw: useId(), pw2: useId() };
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);

  const canRequest = isEmail(email) && token && !isLoading;
  const canReset = resetCode.length === 6 && isStrongPassword(newPassword) && newPassword === confirmPassword && !isLoading;

  const handleRequest = async (e) => {
    e?.preventDefault();
    if (!canRequest) return;
    setError(''); setSuccess('');
    setIsLoading(true);
    busy.show('Sending your reset code...');
    try {
      await call('sendPasswordResetEmail', { email: email.trim(), turnstileToken: token });
      setSuccess('If an account exists for this email, we sent a 6 digit reset code. It expires in 1 hour.');
      setStep(2);
    } catch (err) {
      setError(err?.code === 'functions/resource-exhausted' ? err.message : 'Could not send the reset code. Please try again.');
    } finally {
      setToken('');
      try { captchaRef.current?.reset(); } catch { /* ignore */ }
      busy.hide();
      setIsLoading(false);
    }
  };

  const handleReset = async (e) => {
    e?.preventDefault();
    if (!canReset) return;
    setError(''); setSuccess('');
    setIsLoading(true);
    busy.show('Saving your new password...');
    try {
      await call('resetPasswordWithCode', { email: email.trim(), resetCode, newPassword });
      setSuccess('Your password was reset. Taking you to log in...');
      timer.current = setTimeout(onBackToLogin, 1800);
    } catch (err) {
      const msg = String(err?.message || '');
      if (/expired|request a new/i.test(msg)) { setError('That code expired or was used up. Please request a new one.'); setStep(1); }
      else setError(msg && err?.code !== 'functions/internal' ? msg : 'Could not reset the password. Please try again.');
    } finally {
      busy.hide();
      setIsLoading(false);
    }
  };

  return (
    <Dialog title="Reset Password" onClose={onClose} testId="forgot-modal">
      {error && <Alert>{error}</Alert>}
      {success && <Alert tone="ok">{success}</Alert>}
      {step === 1 ? (
        <form onSubmit={handleRequest} className="space-y-5" noValidate>
          <p className="text-sm text-slate-300">Enter your email and we will send you a code to reset your password. This also unlocks a locked account.</p>
          <Field label="Email address" id={ids.email}>
            <input id={ids.email} type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} autoFocus />
          </Field>
          <Captcha onToken={setToken} captchaRef={captchaRef} />
          <button type="submit" disabled={!canRequest} className={primaryBtn(canRequest)}>{isLoading ? 'Sending...' : 'Send Reset Code'}</button>
        </form>
      ) : (
        <form onSubmit={handleReset} className="space-y-5" noValidate>
          <Field label="6 digit reset code" id={ids.code}>
            <input id={ids.code} inputMode="numeric" autoComplete="one-time-code" value={resetCode} onChange={(e) => setResetCode(e.target.value.replace(/\D/g, '').slice(0, 6))} className={`${inputCls} text-center font-mono text-2xl tracking-[0.5em]`} placeholder="000000" autoFocus />
          </Field>
          <div>
            <Field label="New password" id={ids.pw}>
              <input id={ids.pw} type="password" autoComplete="new-password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} className={inputCls} />
            </Field>
            <PasswordChecklist password={newPassword} />
          </div>
          <Field label="Confirm new password" id={ids.pw2} error={confirmPassword && newPassword !== confirmPassword ? 'Passwords do not match' : ''}>
            <input id={ids.pw2} type="password" autoComplete="new-password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} className={inputCls} />
          </Field>
          <button type="submit" disabled={!canReset} className={primaryBtn(canReset)}>{isLoading ? 'Saving...' : 'Reset Password'}</button>
          <button type="button" onClick={() => { setStep(1); setResetCode(''); setNewPassword(''); setConfirmPassword(''); setError(''); setSuccess(''); }} className="w-full text-sm text-slate-400 hover:text-white">Request a new code</button>
        </form>
      )}
      <p className="text-center text-sm">
        <button type="button" onClick={onBackToLogin} className="text-slate-400 hover:text-white">Back to log in</button>
      </p>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ Success */
export function SuccessModal({ message, onClose }) {
  return (
    <Dialog title="Request received" onClose={onClose} testId="success-modal">
      <div className="text-center">
        <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-green-500/15">
          <CheckCircle2 className="h-10 w-10 text-green-400" />
        </div>
        <p className="leading-relaxed text-slate-300">{message}</p>
        <button type="button" onClick={onClose} className="mt-6 rounded-lg bg-cyan-400 px-8 py-3 font-semibold text-slate-950 hover:bg-cyan-300">Done</button>
      </div>
    </Dialog>
  );
}
