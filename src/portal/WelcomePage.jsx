// Public page a new client or admin lands on from their one time link: /welcome?invite=...
//
// Flow: preview (changes nothing, safe for link scanners) -> "Start setup" burns the link and emails a
// 6 digit activation code -> popup asks for the code and warns not to leave -> set password -> done.
// The session token lives only in memory, so leaving or refreshing the page ends the setup for good.
import React, { useEffect, useState } from 'react';
import { httpsCallable } from 'firebase/functions';
import { signInWithEmailAndPassword } from 'firebase/auth';
import { ShieldCheck, KeyRound, CheckCircle2, AlertTriangle, Loader2, Eye, EyeOff, Mail } from 'lucide-react';
import { auth, functions } from '../services/firebase';
import { busy as overlay } from '../components/BusyOverlay';
import { Field, Input, Button, ErrorNote, Card, friendlyError, fmtPhone, cx, isStrongPassword, PasswordChecklist } from './ui';

const call = (name) => httpsCallable(functions, name);


const FATAL = /locked|expired|cancelled|not valid|already opened|works only once|timed out|already used|new invite|resend your invite|new link/i;
// Errors where the person can safely restart with a fresh link sent to the email on the invite.
const RESTARTABLE = /already used|works only once|timed out|expired|new link/i;

export default function WelcomePage({ inviteParam, onDone, onShowTerms, onShowPrivacy }) {
  const [stage, setStage] = useState('loading'); // loading | intro | code | details | done | error
  const [invite, setInvite] = useState(null);
  const [session, setSession] = useState(null); // { sessionToken, emailMasked, codeMinutes, sendsLeft } (memory only)
  const [fatal, setFatal] = useState('');
  const [code, setCode] = useState('');
  const [details, setDetails] = useState(null);
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [terms, setTerms] = useState(false);
  const [emailUpdates, setEmailUpdates] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [linkMsg, setLinkMsg] = useState('');

  const isAdmin = (details?.kind || session?.kind || invite?.kind) === 'admin';
  const inProgress = stage === 'code' || stage === 'details';

  useEffect(() => {
    let alive = true;
    if (!inviteParam) { setFatal('This page needs the one time link InnoVend sent you.'); setStage('error'); return undefined; }
    call('getOnboardingInvite')({ invite: inviteParam })
      .then((r) => { if (alive) { setInvite(r.data); setStage('intro'); } })
      .catch((e) => { if (alive) { setFatal(friendlyError(e)); setStage('error'); } });
    return () => { alive = false; };
  }, [inviteParam]);

  // Warn before closing, refreshing or navigating away mid setup.
  useEffect(() => {
    if (!inProgress) return undefined;
    const handler = (e) => { e.preventDefault(); e.returnValue = ''; return ''; };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [inProgress]);

  const failHard = (err) => {
    const msg = friendlyError(err);
    if (FATAL.test(msg)) { setFatal(msg); setStage('error'); return true; }
    setError(msg);
    return false;
  };

  const requestNewLink = async () => {
    setBusy(true); setLinkMsg('');
    try {
      const r = await call('requestNewOnboardingLink')({ invite: inviteParam });
      setLinkMsg(r.data.message);
    } catch (err) { setLinkMsg(friendlyError(err)); } finally { setBusy(false); }
  };

  const start = async () => {
    setBusy(true); setError('');
    overlay.show('Starting your secure setup and emailing your code...');
    try {
      const r = await call('startOnboardingSession')({ invite: inviteParam });
      setSession(r.data);
      setStage('code');
    } catch (err) { failHard(err); } finally { overlay.hide(); setBusy(false); }
  };

  const verify = async (e) => {
    e?.preventDefault();
    setBusy(true); setError(''); setNote('');
    overlay.show('Checking your code...');
    try {
      const r = await call('verifyOnboardingCode')({ invite: inviteParam, sessionToken: session.sessionToken, accessCode: code });
      setDetails({ kind: r.data.kind, firstName: r.data.firstName, lastName: r.data.lastName, phone: r.data.phone || '', title: r.data.title || '', email: r.data.email, businessName: r.data.businessName });
      setStage('details');
    } catch (err) { failHard(err); } finally { overlay.hide(); setBusy(false); }
  };

  const newCode = async () => {
    setBusy(true); setError(''); setNote('');
    try {
      const r = await call('resendOnboardingCode')({ invite: inviteParam, sessionToken: session.sessionToken });
      setSession((s) => ({ ...s, sendsLeft: r.data.sendsLeft }));
      setCode('');
      setNote('We emailed you a new code. Only the newest code works.');
    } catch (err) { failHard(err); } finally { setBusy(false); }
  };

  const finish = async (e) => {
    e?.preventDefault();
    setError('');
    if (!isStrongPassword(pw)) { setError('Please meet every password rule below the box.'); return; }
    if (pw !== pw2) { setError('The passwords do not match.'); return; }
    if (!terms) { setError('Please accept the terms to continue.'); return; }
    setBusy(true);
    overlay.show(isAdmin ? 'Creating your admin account...' : 'Creating your account...', 1, 2);
    try {
      await call('completeOnboarding')({
        invite: inviteParam, sessionToken: session.sessionToken, password: pw, acceptTerms: true, emailUpdates,
        firstName: details.firstName, lastName: details.lastName, phone: details.phone, title: details.title,
      });
      // Clients go straight into their portal. Admins must sign in through the admin portal with 2FA.
      overlay.show(isAdmin ? 'All set. Finishing up...' : 'Signing you in...', 2, 2);
      if (details.kind !== 'admin') await signInWithEmailAndPassword(auth, details.email, pw);
      setStage('done');
    } catch (err) { failHard(err); } finally { overlay.hide(); setBusy(false); }
  };

  const shell = (children) => (
    <div className="min-h-screen pt-24 pb-16 px-4 flex justify-center" data-testid="welcome-page">
      <div className="w-full max-w-md">
        <div className="flex items-center gap-2 mb-6 justify-center">
          <div className="w-10 h-10 bg-gradient-to-br from-blue-400 to-cyan-400 rounded-lg flex items-center justify-center text-2xl">🏪</div>
          <span className="text-xl font-bold">{isAdmin ? 'InnoVend admin setup' : 'InnoVend client portal'}</span>
        </div>
        <Card className="p-6">{children}</Card>
        <p className="text-center text-xs text-gray-500 mt-4">Need help? Email <a className="text-blue-300" href="mailto:hello@innovend.net">hello@innovend.net</a></p>
      </div>
    </div>
  );

  const StayWarning = () => (
    <div className="flex gap-3 p-3 bg-yellow-500/10 border border-yellow-400/40 rounded-lg text-sm text-yellow-100" data-testid="stay-warning">
      <AlertTriangle className="w-5 h-5 text-yellow-300 flex-shrink-0" />
      <p><b>Stay on this page.</b> You can switch to your email app to get the code, but do not close, refresh or leave this page until you finish. Your link has now been used, so leaving means requesting a new link and starting over.</p>
    </div>
  );

  if (stage === 'loading') return shell(<div className="text-center py-10 text-gray-400"><Loader2 className="w-6 h-6 animate-spin inline mr-2" />Checking your invite...</div>);

  if (stage === 'error') {
    return shell(
      <div className="text-center py-4">
        <AlertTriangle className="w-12 h-12 text-yellow-300 mx-auto mb-3" />
        <h1 className="text-xl font-bold mb-2">We could not open this invite</h1>
        <p className="text-gray-400 text-sm">{fatal}</p>
        {inviteParam && RESTARTABLE.test(fatal) && !/cancelled|locked/i.test(fatal) && (
          linkMsg
            ? <p className="mt-5 text-sm text-green-300" data-testid="new-link-msg">{linkMsg}</p>
            : <Button className="mt-5 w-full" onClick={requestNewLink} loading={busy} data-testid="new-link"><Mail className="w-4 h-4" /> Email me a new link</Button>
        )}
        <Button className="mt-3" variant="secondary" onClick={() => onDone && onDone('home')}>Go to innovend.net</Button>
      </div>,
    );
  }

  if (stage === 'done') {
    return shell(
      <div className="text-center py-4">
        <CheckCircle2 className="w-14 h-14 text-green-400 mx-auto mb-3" />
        <h1 className="text-2xl font-bold mb-2">You are all set, {details.firstName}!</h1>
        {isAdmin ? (
          <>
            <p className="text-gray-400 text-sm">Your admin account is ready. Sign in at the admin portal with <b>{details.email}</b> and your new password. Each time, we email you a 6 digit sign in code.</p>
            <Button className="mt-6 w-full" onClick={() => { window.location.href = '/admin-access-secure-portal'; }} data-testid="open-admin">Go to the admin portal</Button>
          </>
        ) : (
          <>
            <p className="text-gray-400 text-sm">Your portal for {details.businessName} is ready. Next time, sign in at innovend.net with <b>{details.email}</b> using <b>Log In</b>.</p>
            <Button className="mt-6 w-full" onClick={() => onDone && onDone('dashboard')} data-testid="open-portal">Open my portal</Button>
          </>
        )}
      </div>,
    );
  }

  return shell(
    <>
      <div className="flex gap-1.5 mb-5" aria-hidden="true">
        {[0, 1, 2].map((i) => <div key={i} className={cx('h-1.5 flex-1 rounded-full', ({ intro: 0, code: 1, details: 2 }[stage]) >= i ? 'bg-blue-400' : 'bg-slate-700')} />)}
      </div>

      {(stage === 'intro' || stage === 'code') && (
        <div className="space-y-4">
          <div>
            <h1 className="text-2xl font-bold">Welcome, {invite.firstName}!</h1>
            <p className="text-gray-400 text-sm mt-1">{invite.kind === 'admin'
              ? 'You have been invited to be an InnoVend admin. Setup takes about 2 minutes.'
              : <>Let's set up the InnoVend portal for <b className="text-white">{invite.businessName}</b>. It takes about 2 minutes.</>}</p>
          </div>
          <div className="flex gap-3 p-3 bg-blue-500/10 border border-blue-400/30 rounded-lg text-sm">
            <ShieldCheck className="w-5 h-5 text-blue-300 flex-shrink-0" />
            <p>This is a one time link. Tapping <b>Start setup</b> uses it up and emails a 6 digit activation code to <b>{invite.emailMasked}</b>. Finish on this page without leaving it.</p>
          </div>
          <ErrorNote>{stage === 'intro' ? error : ''}</ErrorNote>
          <Button className="w-full" onClick={start} loading={busy && stage === 'intro'} data-testid="start-setup"><Mail className="w-4 h-4" /> Start setup and email my code</Button>
        </div>
      )}

      {stage === 'code' && (
        <div className="fixed inset-0 z-[70] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="code-title">
          <form onSubmit={verify} className="w-full max-w-md bg-slate-900 border border-slate-700 rounded-2xl p-6 space-y-4 shadow-2xl" data-testid="code-popup">
            <div>
              <h2 id="code-title" className="text-xl font-bold">Enter your activation code</h2>
              <p className="text-gray-400 text-sm mt-1">We just emailed a 6 digit code to <b className="text-white">{session.emailMasked}</b>. It works for {session.codeMinutes} minutes. Check spam if you do not see it.</p>
            </div>
            <StayWarning />
            <Field label="Activation code">
              <Input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                className="text-center text-2xl font-mono tracking-[0.4em]" placeholder="------" autoFocus autoComplete="one-time-code" inputMode="numeric" name="accessCode" />
            </Field>
            <ErrorNote>{error}</ErrorNote>
            {note && <p className="text-sm text-green-300">{note}</p>}
            <Button type="submit" className="w-full" loading={busy} disabled={code.length !== 6}>Continue</Button>
            {session.sendsLeft > 0 && (
              <button type="button" className="w-full text-sm text-blue-300 underline disabled:opacity-50" onClick={newCode} disabled={busy} data-testid="new-code">Email me a new code</button>
            )}
          </form>
        </div>
      )}

      {stage === 'details' && (
        <form onSubmit={finish} className="space-y-4">
          <div>
            <h1 className="text-xl font-bold">Code confirmed. Now create your password.</h1>
            <p className="text-gray-400 text-sm mt-1">You will sign in with <b className="text-white">{details.email}</b>.</p>
          </div>
          <StayWarning />
          <div className="grid grid-cols-2 gap-3">
            <Field label="First name"><Input value={details.firstName} onChange={(e) => setDetails({ ...details, firstName: e.target.value })} autoComplete="given-name" /></Field>
            <Field label="Last name"><Input value={details.lastName} onChange={(e) => setDetails({ ...details, lastName: e.target.value })} autoComplete="family-name" /></Field>
          </div>
          <Field label="Mobile phone" hint={details.phone ? fmtPhone(details.phone) : ''}><Input inputMode="numeric" value={details.phone} onChange={(e) => setDetails({ ...details, phone: e.target.value.replace(/\D/g, '').slice(0, 10) })} autoComplete="tel-national" /></Field>
          <input type="email" autoComplete="username" value={details.email} readOnly hidden />
          <Field label="Password">
            <div className="relative">
              <Input type={showPw ? 'text' : 'password'} value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" name="new-password" />
              <button type="button" className="absolute right-3 top-3 text-gray-400" onClick={() => setShowPw(!showPw)} aria-label="Show password">{showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}</button>
            </div>
            <PasswordChecklist password={pw} />
          </Field>
          <Field label="Confirm password"><Input type={showPw ? 'text' : 'password'} value={pw2} onChange={(e) => setPw2(e.target.value)} autoComplete="new-password" name="confirm-password" /></Field>
          <div className="flex gap-3 text-sm items-start">
            <input id="welcome-terms" type="checkbox" className="mt-1 w-4 h-4 flex-shrink-0 cursor-pointer" checked={terms} onChange={(e) => setTerms(e.target.checked)} name="terms" />
            <p><label htmlFor="welcome-terms" className="cursor-pointer">I agree to the InnoVend</label> <button type="button" className="text-blue-300 underline" onClick={onShowTerms}>Terms of Service</button> <label htmlFor="welcome-terms" className="cursor-pointer">and</label> <button type="button" className="text-blue-300 underline" onClick={onShowPrivacy}>Privacy Policy</button><label htmlFor="welcome-terms" className="cursor-pointer">{isAdmin ? ', and I will keep my admin login private.' : `, and I am authorized to manage this account for ${details.businessName}.`}</label></p>
          </div>
          {!isAdmin && (
            <div className="flex gap-3 text-sm items-start">
              <input id="welcome-updates" type="checkbox" className="mt-1 w-4 h-4 flex-shrink-0 cursor-pointer" checked={emailUpdates} onChange={(e) => setEmailUpdates(e.target.checked)} />
              <p><label htmlFor="welcome-updates" className="cursor-pointer text-gray-400">Email me about restocks and service updates.</label></p>
            </div>
          )}
          <ErrorNote>{error}</ErrorNote>
          <Button type="submit" className="w-full" loading={busy}><KeyRound className="w-4 h-4" /> {isAdmin ? 'Create my admin account' : 'Create my portal'}</Button>
        </form>
      )}
    </>,
  );
}
