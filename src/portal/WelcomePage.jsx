// Public page a new client lands on from their invite email: /welcome?invite=...
import React, { useEffect, useState } from 'react';
import { httpsCallable } from 'firebase/functions';
import { signInWithEmailAndPassword } from 'firebase/auth';
import { ShieldCheck, KeyRound, CheckCircle2, AlertTriangle, Loader2, Eye, EyeOff } from 'lucide-react';
import { auth, functions } from '../services/firebase';
import { Field, Input, Button, ErrorNote, Card, friendlyError, fmtPhone, cx } from './ui';

const call = (name) => httpsCallable(functions, name);

const passwordChecks = (pw) => [
  { ok: pw.length >= 10, label: 'At least 10 characters' },
  { ok: /[A-Za-z]/.test(pw), label: 'A letter' },
  { ok: /\d/.test(pw), label: 'A number' },
];

export default function WelcomePage({ inviteParam, onDone, onShowTerms, onShowPrivacy }) {
  const [stage, setStage] = useState('loading'); // loading | code | details | done | error
  const [invite, setInvite] = useState(null);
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

  useEffect(() => {
    let alive = true;
    if (!inviteParam) { setFatal('This page needs the link from your InnoVend invite email.'); setStage('error'); return undefined; }
    call('getOnboardingInvite')({ invite: inviteParam })
      .then((r) => { if (alive) { setInvite(r.data); setStage('code'); } })
      .catch((e) => { if (alive) { setFatal(friendlyError(e)); setStage('error'); } });
    return () => { alive = false; };
  }, [inviteParam]);

  const verify = async (e) => {
    e?.preventDefault();
    setBusy(true); setError('');
    try {
      const r = await call('verifyOnboardingCode')({ invite: inviteParam, accessCode: code });
      setDetails({ firstName: r.data.firstName, lastName: r.data.lastName, phone: r.data.phone || '', title: r.data.title || '', email: r.data.email, businessName: r.data.businessName });
      setStage('details');
    } catch (err) {
      const msg = friendlyError(err);
      if (/locked|expired|cancelled|not valid/i.test(msg)) { setFatal(msg); setStage('error'); } else setError(msg);
    } finally { setBusy(false); }
  };

  const finish = async (e) => {
    e?.preventDefault();
    setError('');
    if (passwordChecks(pw).some((c) => !c.ok)) { setError('Please choose a stronger password.'); return; }
    if (pw !== pw2) { setError('The passwords do not match.'); return; }
    if (!terms) { setError('Please accept the terms to continue.'); return; }
    setBusy(true);
    try {
      await call('completeOnboarding')({
        invite: inviteParam, accessCode: code, password: pw, acceptTerms: true, emailUpdates,
        firstName: details.firstName, lastName: details.lastName, phone: details.phone, title: details.title,
      });
      await signInWithEmailAndPassword(auth, details.email, pw);
      setStage('done');
    } catch (err) { setError(friendlyError(err)); } finally { setBusy(false); }
  };

  const shell = (children) => (
    <div className="min-h-screen pt-24 pb-16 px-4 flex justify-center" data-testid="welcome-page">
      <div className="w-full max-w-md">
        <div className="flex items-center gap-2 mb-6 justify-center">
          <div className="w-10 h-10 bg-gradient-to-br from-blue-400 to-cyan-400 rounded-lg flex items-center justify-center text-2xl">🏪</div>
          <span className="text-xl font-bold">InnoVend client portal</span>
        </div>
        <Card className="p-6">{children}</Card>
        <p className="text-center text-xs text-gray-500 mt-4">Need help? Email <a className="text-blue-300" href="mailto:hello@innovend.net">hello@innovend.net</a></p>
      </div>
    </div>
  );

  if (stage === 'loading') return shell(<div className="text-center py-10 text-gray-400"><Loader2 className="w-6 h-6 animate-spin inline mr-2" />Checking your invite...</div>);

  if (stage === 'error') {
    return shell(
      <div className="text-center py-4">
        <AlertTriangle className="w-12 h-12 text-yellow-300 mx-auto mb-3" />
        <h1 className="text-xl font-bold mb-2">We could not open this invite</h1>
        <p className="text-gray-400 text-sm">{fatal}</p>
        <Button className="mt-5" variant="secondary" onClick={() => onDone && onDone('home')}>Go to innovend.net</Button>
      </div>,
    );
  }

  if (stage === 'done') {
    return shell(
      <div className="text-center py-4">
        <CheckCircle2 className="w-14 h-14 text-green-400 mx-auto mb-3" />
        <h1 className="text-2xl font-bold mb-2">You are all set, {details.firstName}!</h1>
        <p className="text-gray-400 text-sm">Your portal for {details.businessName} is ready. Next time, sign in at innovend.net with <b>{details.email}</b> using <b>Log In</b>.</p>
        <Button className="mt-6 w-full" onClick={() => onDone && onDone('dashboard')} data-testid="open-portal">Open my portal</Button>
      </div>,
    );
  }

  return shell(
    <>
      <div className="flex gap-1.5 mb-5" aria-hidden="true">
        {[0, 1].map((i) => <div key={i} className={cx('h-1.5 flex-1 rounded-full', (stage === 'code' ? 0 : 1) >= i ? 'bg-blue-400' : 'bg-slate-700')} />)}
      </div>

      {stage === 'code' && (
        <form onSubmit={verify} className="space-y-4">
          <div>
            <h1 className="text-2xl font-bold">Welcome, {invite.firstName}!</h1>
            <p className="text-gray-400 text-sm mt-1">Let's set up the InnoVend portal for <b className="text-white">{invite.businessName}</b>. It takes about 2 minutes.</p>
          </div>
          <div className="flex gap-3 p-3 bg-blue-500/10 border border-blue-400/30 rounded-lg text-sm">
            <ShieldCheck className="w-5 h-5 text-blue-300 flex-shrink-0" />
            <p>{invite.codeDelivery === 'email'
              ? 'Enter the 6 character access code from your invite email.'
              : `Enter the 6 character access code InnoVend texted you${invite.phoneLast4 ? ` (to the number ending in ${invite.phoneLast4})` : ''}.`}</p>
          </div>
          <Field label="Access code">
            <Input value={code} onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))}
              className="text-center text-2xl font-mono tracking-[0.4em] uppercase" placeholder="------" autoFocus autoComplete="one-time-code" inputMode="text" name="accessCode" />
          </Field>
          <ErrorNote>{error}</ErrorNote>
          <Button type="submit" className="w-full" loading={busy} disabled={code.length !== 6}>Continue</Button>
          <p className="text-xs text-gray-500 text-center">No code? Reply to the invite email or text Anay and we will send it again.</p>
        </form>
      )}

      {stage === 'details' && (
        <form onSubmit={finish} className="space-y-4">
          <div>
            <h1 className="text-xl font-bold">Confirm your info and create a password</h1>
            <p className="text-gray-400 text-sm mt-1">You will sign in with <b className="text-white">{details.email}</b>.</p>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="First name"><Input value={details.firstName} onChange={(e) => setDetails({ ...details, firstName: e.target.value })} autoComplete="given-name" /></Field>
            <Field label="Last name"><Input value={details.lastName} onChange={(e) => setDetails({ ...details, lastName: e.target.value })} autoComplete="family-name" /></Field>
          </div>
          <Field label="Mobile phone" hint={details.phone ? fmtPhone(details.phone) : ''}><Input inputMode="numeric" value={details.phone} onChange={(e) => setDetails({ ...details, phone: e.target.value.replace(/\D/g, '').slice(0, 10) })} autoComplete="tel-national" /></Field>
          <Field label="Password">
            <div className="relative">
              <Input type={showPw ? 'text' : 'password'} value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" name="new-password" />
              <button type="button" className="absolute right-3 top-3 text-gray-400" onClick={() => setShowPw(!showPw)} aria-label="Show password">{showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}</button>
            </div>
            <div className="flex flex-wrap gap-3 mt-2 text-xs">
              {passwordChecks(pw).map((c) => <span key={c.label} className={c.ok ? 'text-green-400' : 'text-gray-500'}>{c.ok ? '✓' : '○'} {c.label}</span>)}
            </div>
          </Field>
          <Field label="Confirm password"><Input type={showPw ? 'text' : 'password'} value={pw2} onChange={(e) => setPw2(e.target.value)} autoComplete="new-password" name="confirm-password" /></Field>
          <label className="flex gap-3 text-sm items-start">
            <input type="checkbox" className="mt-1 w-4 h-4" checked={terms} onChange={(e) => setTerms(e.target.checked)} name="terms" />
            <span>I agree to the InnoVend <button type="button" className="text-blue-300 underline" onClick={onShowTerms}>Terms of Service</button> and <button type="button" className="text-blue-300 underline" onClick={onShowPrivacy}>Privacy Policy</button>, and I am authorized to manage this account for {details.businessName}.</span>
          </label>
          <label className="flex gap-3 text-sm items-start">
            <input type="checkbox" className="mt-1 w-4 h-4" checked={emailUpdates} onChange={(e) => setEmailUpdates(e.target.checked)} />
            <span className="text-gray-400">Email me about restocks and service updates.</span>
          </label>
          <ErrorNote>{error}</ErrorNote>
          <Button type="submit" className="w-full" loading={busy}><KeyRound className="w-4 h-4" /> Create my portal</Button>
        </form>
      )}
    </>,
  );
}
