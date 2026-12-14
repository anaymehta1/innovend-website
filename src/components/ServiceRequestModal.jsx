// "Request a Machine" form: 4 short steps, saved to Firestore (serviceRequests).
// The server checks the CAPTCHA token and sends the confirmation and the admin alert
// (onNewServiceRequest), so the browser no longer calls an email function directly.
import React, { useEffect, useId, useRef, useState } from 'react';
import { getOutreachToken, lookupOutreach } from '../services/outreach';
import { Check, X } from 'lucide-react';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { Turnstile } from '@marsidev/react-turnstile';
import { db } from '../services/firebase';
import { busy } from './BusyOverlay';
import { Dialog } from './AuthModals';
import { isEmail } from '../utils/validate';

const TURNSTILE_SITE_KEY = import.meta.env.VITE_TURNSTILE_SITE_KEY;
const SUPPORT = 'hello@innovend.net';

const EMPTY = {
  email: '', firstName: '', lastName: '', businessName: '', address: '', city: '', state: 'MD', zip: '', phone: '',
  contactMethod: '', contactMethodOther: '', locationType: '', locationTypeOther: '', hasVending: '', dailyPeopleCount: '',
  hearAbout: '', referral: '', additionalInfo: '', termsAgreed: false, finalTermsAgreed: false,
};

// Max lengths match firestore.rules so a long answer is cut in the box instead of failing on submit.
const MAX = { email: 200, firstName: 60, lastName: 60, businessName: 120, address: 200, city: 80, zip: 5, phone: 10, contactMethodOther: 120, locationTypeOther: 120, hearAbout: 200, referral: 200, additionalInfo: 2000 };

const LOCATION_TYPES = ['Office', 'Gym or Fitness Center', 'Pool or Clubhouse', 'Salon or Spa', 'Hotel', 'Apartment or HOA', 'School', 'Medical Office', 'Other'];

const validators = {
  email: (v) => (!v ? 'Email is required' : !isEmail(v) ? 'Please enter a valid email address' : ''),
  firstName: (v) => (v.trim().length < 2 ? 'Please enter your first name' : ''),
  lastName: (v) => (v.trim().length < 2 ? 'Please enter your last name' : ''),
  businessName: (v) => (v.trim().length < 2 ? 'Please enter your business name' : ''),
  address: (v) => (v.trim().length < 5 ? 'Please enter the full street address' : ''),
  city: (v) => (v.trim().length < 2 ? 'Please enter the city' : ''),
  zip: (v) => (v.length !== 5 ? 'ZIP code must be 5 digits' : ''),
  phone: (v) => (v.length !== 10 ? 'Phone number must be 10 digits' : ''),
};

const base = 'w-full rounded-lg border bg-slate-800 px-4 py-3 text-white placeholder-slate-500 focus:outline-none';
const btn = (on, tone = 'cyan') => `flex-1 rounded-lg py-3 font-semibold transition ${on ? (tone === 'cyan' ? 'bg-cyan-400 text-slate-950 hover:bg-cyan-300' : 'bg-slate-700 text-white hover:bg-slate-600') : 'cursor-not-allowed bg-slate-700 text-slate-400'}`;

export default function ServiceRequestModal({ onClose, onShowTerms, onSubmitted }) {
  const [step, setStep] = useState(1);
  const [f, setF] = useState(EMPTY);
  const [touched, setTouched] = useState({});
  const [token, setToken] = useState('');
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const captchaRef = useRef(null);

  // Visitors who came from an outreach email get their name, business and email filled in.
  useEffect(() => {
    let live = true;
    lookupOutreach().then((r) => {
      if (!live || !r) return;
      const [first = '', ...rest] = String(r.contactName || '').split(/\s+/);
      setF((p) => ({
        ...p,
        email: p.email || (r.email || '').slice(0, MAX.email),
        firstName: p.firstName || first.slice(0, MAX.firstName),
        lastName: p.lastName || rest.join(' ').slice(0, MAX.lastName),
        businessName: p.businessName || (r.business || '').slice(0, MAX.businessName),
        city: p.city || (r.city || '').slice(0, MAX.city),
      }));
    });
    return () => { live = false; };
  }, []);
  const uid = useId();
  const id = (k) => `${uid}-${k}`;

  const set = (k, v) => {
    let val = v;
    if (k === 'phone' || k === 'zip') val = String(v).replace(/\D/g, '').slice(0, MAX[k]);
    setF((p) => ({ ...p, [k]: val }));
  };
  const errOf = (k) => (validators[k] ? validators[k](f[k]) : '');
  const showErr = (k) => touched[k] && errOf(k);

  const step1Ok = !errOf('email') && f.termsAgreed;
  const step2Ok = ['firstName', 'lastName', 'businessName', 'address', 'city', 'zip', 'phone'].every((k) => !errOf(k))
    && f.contactMethod && f.locationType && f.hasVending && f.dailyPeopleCount
    && (f.contactMethod !== 'Other' || f.contactMethodOther.trim())
    && (f.locationType !== 'Other' || f.locationTypeOther.trim());
  const canSubmit = f.finalTermsAgreed && token && !sending;

  const goStep2 = () => { setTouched((t) => ({ ...t, email: true })); if (step1Ok) setStep(2); };
  const goStep3 = () => {
    setTouched((t) => ({ ...t, firstName: true, lastName: true, businessName: true, address: true, city: true, zip: true, phone: true }));
    if (step2Ok) setStep(3);
  };

  const submit = async () => {
    if (!canSubmit) return;
    setError('');
    setSending(true);
    busy.show('Sending your request...');
    try {
      const payload = {};
      Object.keys(EMPTY).forEach((k) => { payload[k] = typeof f[k] === 'string' ? f[k].trim() : f[k]; });
      const outreachToken = getOutreachToken();
      await addDoc(collection(db, 'serviceRequests'), { ...payload, ...(outreachToken ? { outreachToken } : {}), turnstileToken: token, submittedAt: serverTimestamp(), status: 'pending' });
      onSubmitted('Thanks! Your request is in. We will reach out within 3 business days, and a confirmation is on its way to your email.');
    } catch (err) {
      setToken('');
      try { captchaRef.current?.reset(); } catch { /* ignore */ }
      setError(err?.code === 'unavailable'
        ? 'Network error. Please check your connection and try again.'
        : `We could not send your request. Please try again, or email ${SUPPORT}.`);
    } finally {
      busy.hide();
      setSending(false);
    }
  };

  const input = (k, label, extra = {}) => (
    <div className={extra.wrap}>
      <label htmlFor={id(k)} className="mb-2 block text-sm font-medium text-slate-200">{label}{extra.optional ? '' : ' *'}</label>
      {extra.help && <p className="mb-2 text-xs text-slate-400">{extra.help}</p>}
      <input
        id={id(k)}
        type={extra.type || 'text'}
        inputMode={extra.inputMode}
        autoComplete={extra.autoComplete}
        value={f[k]}
        maxLength={k === 'phone' || k === 'zip' ? undefined : MAX[k]}
        placeholder={extra.placeholder}
        onChange={(e) => set(k, e.target.value)}
        onBlur={() => setTouched((t) => ({ ...t, [k]: true }))}
        aria-invalid={!!showErr(k)}
        aria-describedby={showErr(k) ? `${id(k)}-err` : undefined}
        className={`${base} ${showErr(k) ? 'border-red-500' : 'border-slate-700 focus:border-cyan-400'}`}
      />
      {showErr(k) && <p id={`${id(k)}-err`} className="mt-1 flex items-center gap-1 text-sm text-red-400"><X className="h-4 w-4" /> {errOf(k)}</p>}
    </div>
  );

  const radios = (k, label, options, otherKey) => (
    <fieldset>
      <legend className="mb-2 block text-sm font-medium text-slate-200">{label} *</legend>
      <div className="grid gap-2 sm:grid-cols-2">
        {options.map((o) => (
          <label key={o} className={`flex cursor-pointer items-center gap-3 rounded-lg border px-4 py-3 text-sm transition ${f[k] === o ? 'border-cyan-400 bg-cyan-400/10 text-white' : 'border-slate-700 bg-slate-800 text-slate-300 hover:border-slate-500'}`}>
            <input type="radio" name={id(k)} value={o} checked={f[k] === o} onChange={(e) => set(k, e.target.value)} className="accent-cyan-400" />
            {o}
          </label>
        ))}
      </div>
      {otherKey && f[k] === 'Other' && (
        <input aria-label={`${label} (other)`} value={f[otherKey]} maxLength={MAX[otherKey]} onChange={(e) => set(otherKey, e.target.value)} placeholder="Please describe" className={`${base} mt-3 border-slate-700 focus:border-cyan-400`} />
      )}
    </fieldset>
  );

  const terms = (k, text) => (
    // Only the box and the words toggle it; empty space on the row does not.
    <div className="flex items-start gap-3 text-sm text-slate-300">
      <input id={id(k)} type="checkbox" checked={f[k]} onChange={(e) => set(k, e.target.checked)} className="mt-1 h-4 w-4 flex-shrink-0 cursor-pointer accent-cyan-400" />
      <p><label htmlFor={id(k)} className="cursor-pointer">{text}</label>{' '}<button type="button" onClick={onShowTerms} className="text-cyan-300 underline-offset-2 hover:underline">Terms and Conditions</button>.</p>
    </div>
  );

  const STEPS = ['Email', 'Your details', 'Extras', 'Review'];

  return (
    <Dialog title="Request a Free Machine" onClose={onClose} wide testId="service-request-modal">
      <ol className="flex items-center gap-2" aria-label="Form progress">
        {STEPS.map((s, i) => (
          <li key={s} className="flex flex-1 items-center gap-2" aria-current={step === i + 1 ? 'step' : undefined}>
            <span className={`flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full text-sm font-bold ${step > i + 1 ? 'bg-cyan-400 text-slate-950' : step === i + 1 ? 'bg-cyan-400/20 text-cyan-200 ring-2 ring-cyan-400' : 'bg-slate-800 text-slate-500'}`}>
              {step > i + 1 ? <Check className="h-4 w-4" /> : i + 1}
            </span>
            <span className={`hidden text-xs sm:block ${step === i + 1 ? 'text-white' : 'text-slate-500'}`}>{s}</span>
            {i < STEPS.length - 1 && <span className={`h-px flex-1 ${step > i + 1 ? 'bg-cyan-400' : 'bg-slate-700'}`} />}
          </li>
        ))}
      </ol>

      {step === 1 && (
        <div className="space-y-5">
          <div className="space-y-3 text-slate-300">
            <p>Thanks for your interest in InnoVend. This takes about two minutes, and we reply within 3 business days.</p>
            <ul className="list-inside list-disc space-y-1 rounded-lg border border-cyan-400/20 bg-cyan-400/5 p-4 text-sm">
              <li>A machine costs you nothing. You provide the space, power and WiFi.</li>
              <li>Sending this form does not guarantee a placement. We review every request and will be in touch.</li>
            </ul>
          </div>
          {input('email', 'Email address', { type: 'email', autoComplete: 'email', placeholder: 'you@business.com' })}
          {terms('termsAgreed', 'I have read and agree to the')}
          <button type="button" onClick={goStep2} disabled={!f.termsAgreed} className={btn(f.termsAgreed) + ' w-full'} data-testid="sr-next-1">Next</button>
        </div>
      )}

      {step === 2 && (
        <div className="space-y-5">
          <div className="grid gap-4 md:grid-cols-2">
            {input('firstName', 'First name', { autoComplete: 'given-name' })}
            {input('lastName', 'Last name', { autoComplete: 'family-name' })}
          </div>
          {input('businessName', 'Legal name of your business', { autoComplete: 'organization', help: 'The official name your business is registered under.', placeholder: 'ABC Company LLC' })}
          {input('address', 'Business address', { autoComplete: 'address-line1', placeholder: '123 Main Street' })}
          <div className="grid gap-4 md:grid-cols-3">
            {input('city', 'City', { autoComplete: 'address-level2', placeholder: 'Rockville' })}
            <div>
              <label htmlFor={id('state')} className="mb-2 block text-sm font-medium text-slate-200">State *</label>
              <select id={id('state')} value={f.state} onChange={(e) => set('state', e.target.value)} className={`${base} border-slate-700 focus:border-cyan-400`}>
                <option value="MD">MD</option><option value="VA">VA</option><option value="DC">DC</option>
              </select>
            </div>
            {input('zip', 'ZIP code', { inputMode: 'numeric', autoComplete: 'postal-code', placeholder: '20850' })}
          </div>
          {input('phone', 'Phone number', { type: 'tel', inputMode: 'numeric', autoComplete: 'tel-national', placeholder: '3015551234', help: '10 digits. Message and data rates may apply.' })}
          {radios('contactMethod', 'How should we contact you?', ['Email', 'Phone', 'Other'], 'contactMethodOther')}
          {radios('locationType', 'What type of location is it?', LOCATION_TYPES, 'locationTypeOther')}
          {radios('hasVending', 'Do you have vending machines there now?', ['Yes', 'No'])}
          {radios('dailyPeopleCount', 'About how many people are there each day?', ['Under 50', '50-99', '100-250', '250+'])}
          <div className="flex gap-3">
            <button type="button" onClick={() => setStep(1)} className={btn(true, 'gray')}>Back</button>
            <button type="button" onClick={goStep3} className={btn(step2Ok)} data-testid="sr-next-2">Next</button>
          </div>
        </div>
      )}

      {step === 3 && (
        <div className="space-y-5">
          <p className="text-slate-300">These are optional, but they help us plan.</p>
          {input('hearAbout', 'How did you hear about us?', { optional: true, placeholder: 'Google, a referral, social media...' })}
          {input('referral', 'Were you referred by a person or business?', { optional: true, placeholder: 'Name of person or business' })}
          <div>
            <label htmlFor={id('additionalInfo')} className="mb-2 block text-sm font-medium text-slate-200">Anything else we should know?</label>
            <textarea id={id('additionalInfo')} rows={4} maxLength={MAX.additionalInfo} value={f.additionalInfo} onChange={(e) => set('additionalInfo', e.target.value)} placeholder="Hours, foot traffic, where a machine could go..." className={`${base} resize-none border-slate-700 focus:border-cyan-400`} />
          </div>
          <div className="flex gap-3">
            <button type="button" onClick={() => setStep(2)} className={btn(true, 'gray')}>Back</button>
            <button type="button" onClick={() => setStep(4)} className={btn(true)} data-testid="sr-next-3">Next</button>
          </div>
        </div>
      )}

      {step === 4 && (
        <div className="space-y-5">
          <div className="rounded-lg border border-white/10 bg-slate-800/60 p-4">
            <p className="mb-3 text-sm font-semibold text-white">Please check your details</p>
            <dl className="grid gap-x-4 gap-y-1.5 text-sm sm:grid-cols-[auto_1fr]">
              {[
                ['Email', f.email],
                ['Name', `${f.firstName} ${f.lastName}`],
                ['Business', f.businessName],
                ['Address', `${f.address}, ${f.city}, ${f.state} ${f.zip}`],
                ['Phone', f.phone.replace(/(\d{3})(\d{3})(\d{4})/, '($1) $2-$3')],
                ['Contact by', f.contactMethod === 'Other' ? f.contactMethodOther : f.contactMethod],
                ['Location type', f.locationType === 'Other' ? f.locationTypeOther : f.locationType],
                ['Has vending now', f.hasVending],
                ['People per day', f.dailyPeopleCount],
              ].map(([k, v]) => (
                <React.Fragment key={k}><dt className="text-slate-400">{k}</dt><dd className="break-words text-slate-200">{v}</dd></React.Fragment>
              ))}
            </dl>
          </div>
          {terms('finalTermsAgreed', 'By submitting, I confirm I agree to the')}
          <div className="flex justify-center">
            <Turnstile ref={captchaRef} siteKey={TURNSTILE_SITE_KEY} onSuccess={setToken} onError={() => setToken('')} onExpire={() => setToken('')} options={{ theme: 'dark' }} />
          </div>
          {error && <div role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-300">{error}</div>}
          {!canSubmit && !sending && (
            <p className="text-center text-sm text-amber-200">
              {!f.finalTermsAgreed && !token ? 'Please agree to the terms and complete the CAPTCHA check to submit.' : !f.finalTermsAgreed ? 'Please agree to the terms to submit.' : 'Please complete the CAPTCHA check to submit.'}
            </p>
          )}
          <div className="flex gap-3">
            <button type="button" onClick={() => setStep(3)} className={btn(true, 'gray')}>Back</button>
            <button type="button" onClick={submit} disabled={!canSubmit} className={btn(canSubmit)} data-testid="sr-submit">{sending ? 'Sending...' : 'Submit Request'}</button>
          </div>
        </div>
      )}
    </Dialog>
  );
}

const REQUEST_TERMS = [
  ['Purpose of Information Collection', 'The information collected through this form will be used solely to evaluate and process your service request. By submitting this form, you acknowledge and consent to our use of the provided information for this purpose.'],
  ['Privacy Policy', 'We respect your privacy. Any personal or contact information submitted through this form will be securely stored and used only to fulfill your request. Your data will not be shared with any third parties without your explicit consent, except as required by law.'],
  ['Fees and Costs', 'If applicable, fees for services will be clearly communicated to you after your request has been reviewed. Submission of this form does not create a binding contract or obligation to pay unless explicitly agreed upon in writing.'],
  ['Service Limitations', 'While we strive to fulfill all requests to the best of our ability, submission of this form does not guarantee service. We reserve the right to decline any request that falls outside our scope of offerings or for any reason.'],
  ['Liability', 'We are not liable for delays, interruptions, or issues arising from unforeseen circumstances beyond our control. Any costs, damages, or inconveniences incurred as a result of using our services are limited to the extent permitted by law.'],
  ['Consent to Contact', 'By submitting this form, you agree to be contacted using the email or phone number provided. Standard message and data rates may apply for SMS or calls.'],
  ['Modifications', 'We reserve the right to update or modify these terms and conditions at any time. Changes will be effective immediately upon posting to the form or via direct communication.'],
];

export function RequestTermsModal({ onClose }) {
  return (
    <Dialog title="Service Request Terms and Conditions" onClose={onClose} wide testId="request-terms-modal">
      <p className="text-sm text-slate-400">Last updated: December 3, 2024</p>
      <div className="space-y-5 text-slate-300">
        {REQUEST_TERMS.map(([h, t], i) => (
          <div key={h}>
            <h3 className="mb-1 font-semibold text-white">{i + 1}. {h}</h3>
            <p className="leading-relaxed">{t}</p>
          </div>
        ))}
      </div>
      <button type="button" onClick={onClose} className="w-full rounded-lg bg-cyan-400 py-3 font-semibold text-slate-950 hover:bg-cyan-300">Close</button>
    </Dialog>
  );
}
