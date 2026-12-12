// Admin: step by step "Onboard client" wizard.
import React, { useMemo, useState } from 'react';
import { httpsCallable } from 'firebase/functions';
import { functions } from '../services/firebase';
import { CheckCircle2, Copy, MessageSquare, Mail, ShieldCheck, ChevronLeft, ChevronRight, Link as LinkIcon, AlertTriangle } from 'lucide-react';
import {
  Modal, Field, Input, Select, Textarea, Button, ErrorNote, SuccessNote, copyText, friendlyError, fmtPhone,
  MACHINE_TYPES, FACILITY_LOCATIONS, BUSINESS_TYPES, cx,
} from './ui';

const STEPS = ['Contact', 'Business', 'Machine', 'Security', 'Review'];
const isEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v || '');

export function smsHref(phone, body) {
  const digits = String(phone || '').replace(/\D/g, '');
  // iOS and Android both accept "sms:<number>?&body=" well enough.
  return `sms:${digits ? `+1${digits}` : ''}?&body=${encodeURIComponent(body)}`;
}

export function InviteResult({ result, contact, onClose, onAnother }) {
  const [copied, setCopied] = useState('');
  const doCopy = async (what, text) => {
    if (await copyText(text)) {
      setCopied(what);
      setTimeout(() => setCopied(''), 2000);
    }
  };
  return (
    <div className="space-y-5">
      <div className="text-center">
        <CheckCircle2 className="w-14 h-14 text-green-400 mx-auto mb-2" />
        <h3 className="text-xl font-bold">Invite created for {contact.firstName}</h3>
        {result.emailSent ? (
          <p className="text-gray-400 text-sm mt-1">The invite email was sent to {contact.email}.</p>
        ) : (
          <p className="text-yellow-300 text-sm mt-1 flex items-center justify-center gap-1"><AlertTriangle className="w-4 h-4" /> The email did not send. Copy the link below and send it yourself.</p>
        )}
      </div>

      <div className="bg-slate-800 border border-blue-400/30 rounded-xl p-4 text-center">
        <p className="text-xs uppercase tracking-wider text-gray-400 mb-1">Access code</p>
        <p className="text-3xl font-mono font-bold tracking-[0.3em] text-cyan-300" data-testid="access-code">{result.accessCode}</p>
        <p className="text-xs text-gray-500 mt-2">Expires {new Date(result.expiresAt).toLocaleDateString()}. This is the only time you will see this code. Resend makes a new one.</p>
      </div>

      <div className="grid sm:grid-cols-2 gap-3">
        <a href={smsHref(contact.phone, result.smsText)} className="inline-flex items-center justify-center gap-2 px-4 py-3 rounded-lg font-semibold bg-green-600 hover:bg-green-700">
          <MessageSquare className="w-4 h-4" /> Text the code {contact.phone ? `to ${fmtPhone(contact.phone)}` : ''}
        </a>
        <Button variant="secondary" onClick={() => doCopy('sms', result.smsText)}>
          <Copy className="w-4 h-4" /> {copied === 'sms' ? 'Copied!' : 'Copy text message'}
        </Button>
        <Button variant="secondary" onClick={() => doCopy('link', result.link)}>
          <LinkIcon className="w-4 h-4" /> {copied === 'link' ? 'Copied!' : 'Copy invite link'}
        </Button>
        <Button variant="secondary" onClick={() => doCopy('code', result.accessCode)}>
          <Copy className="w-4 h-4" /> {copied === 'code' ? 'Copied!' : 'Copy code only'}
        </Button>
      </div>

      <div className="bg-slate-800/60 rounded-xl p-4 text-sm">
        <p className="font-semibold mb-2">What happens next</p>
        <ol className="list-decimal pl-5 space-y-1 text-gray-300">
          <li>Send {contact.firstName} the access code by text (button above).</li>
          <li>They open the email link, enter the code, create a password and accept the terms.</li>
          <li>You get an email when they finish, and they show up under Clients as active.</li>
        </ol>
      </div>

      <div className="flex flex-wrap gap-3 justify-end">
        {onAnother && <Button variant="ghost" onClick={onAnother}>Onboard another</Button>}
        <Button onClick={onClose}>Done</Button>
      </div>
    </div>
  );
}

export default function OnboardWizard({ businesses = [], prefill = {}, onClose, onCreated }) {
  const blank = useMemo(() => ({
    firstName: prefill.firstName || '',
    lastName: prefill.lastName || '',
    email: prefill.email || '',
    phone: String(prefill.phone || '').replace(/\D/g, '').slice(0, 10),
    title: '',
    businessMode: prefill.businessId ? 'existing' : 'new',
    businessId: prefill.businessId || '',
    businessName: prefill.businessName || '',
    businessType: prefill.businessType || 'other',
    address: prefill.address || '',
    city: prefill.city || '',
    state: prefill.state || 'MD',
    zip: prefill.zip || '',
    addMachine: true,
    machineType: 'combo',
    facilityLocation: '',
    facilityCustom: '',
    machineStatus: 'pending-install',
    installDate: '',
    contractEndDate: '',
    machineId: '',
    codeDelivery: 'text',
    personalNote: '',
  }), [prefill]);

  const [f, setF] = useState(blank);
  const [step, setStep] = useState(0);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState(null);
  const set = (k) => (e) => setF((prev) => ({ ...prev, [k]: e?.target ? (e.target.type === 'checkbox' ? e.target.checked : e.target.value) : e }));

  const selectedBusiness = businesses.find((b) => b.id === f.businessId);

  const stepError = () => {
    if (step === 0) {
      if (!f.firstName.trim() || !f.lastName.trim()) return 'Enter the client\'s first and last name.';
      if (!isEmail(f.email.trim())) return 'Enter a valid email. The invite link goes there.';
      if (f.phone && f.phone.length !== 10) return 'Phone must be 10 digits (or leave it blank).';
      if (f.codeDelivery === 'text' && !f.phone) return null; // warned on security step
    }
    if (step === 1) {
      if (f.businessMode === 'existing' && !f.businessId) return 'Pick a business, or switch to "New business".';
      if (f.businessMode === 'new' && !f.businessName.trim()) return 'Enter the business name.';
      if (f.businessMode === 'new' && f.zip && !/^\d{5}$/.test(f.zip)) return 'ZIP must be 5 digits.';
    }
    if (step === 2 && f.addMachine && f.facilityLocation === 'custom' && !f.facilityCustom.trim()) return 'Type the custom spot, or pick one from the list.';
    return null;
  };

  const next = () => {
    const err = stepError();
    if (err) { setError(err); return; }
    setError('');
    setStep((s) => Math.min(s + 1, STEPS.length - 1));
  };

  const submit = async () => {
    setSaving(true);
    setError('');
    try {
      const create = httpsCallable(functions, 'createOnboardingInvite');
      const payload = {
        firstName: f.firstName.trim(),
        lastName: f.lastName.trim(),
        email: f.email.trim().toLowerCase(),
        phone: f.phone,
        title: f.title.trim(),
        codeDelivery: f.codeDelivery,
        personalNote: f.personalNote.trim(),
      };
      if (f.businessMode === 'existing') payload.businessId = f.businessId;
      else Object.assign(payload, { businessName: f.businessName.trim(), businessType: f.businessType, address: f.address.trim(), city: f.city.trim(), state: f.state, zip: f.zip.trim() });
      if (f.addMachine) {
        payload.machine = {
          add: true,
          machineType: f.machineType,
          facilityLocation: f.facilityLocation === 'custom' ? f.facilityCustom.trim() : f.facilityLocation,
          status: f.machineStatus,
          installDate: f.installDate || null,
          contractEndDate: f.contractEndDate || null,
          machineId: f.machineId.trim() || null,
        };
      }
      const res = await create(payload);
      setResult(res.data);
      onCreated && onCreated(res.data);
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setSaving(false);
    }
  };

  if (result) {
    return (
      <Modal title="Client invited" onClose={onClose}>
        <InviteResult result={result} contact={f} onClose={onClose} onAnother={() => { setResult(null); setF(blank); setStep(0); }} />
      </Modal>
    );
  }

  const footer = (
    <>
      {step > 0 && <Button variant="ghost" onClick={() => { setError(''); setStep(step - 1); }}><ChevronLeft className="w-4 h-4" /> Back</Button>}
      {step < STEPS.length - 1
        ? <Button onClick={next}>Next <ChevronRight className="w-4 h-4" /></Button>
        : <Button variant="success" onClick={submit} loading={saving}><Mail className="w-4 h-4" /> Create invite and send email</Button>}
    </>
  );

  return (
    <Modal title="Onboard a client" subtitle={`Step ${step + 1} of ${STEPS.length}: ${STEPS[step]}`} onClose={onClose} footer={footer}>
      {/* progress */}
      <div className="flex gap-1.5 mb-5" aria-hidden="true">
        {STEPS.map((s, i) => (
          <div key={s} className={cx('h-1.5 flex-1 rounded-full', i <= step ? 'bg-blue-400' : 'bg-slate-700')} />
        ))}
      </div>

      <div className="space-y-4">
        {step === 0 && (
          <>
            <p className="text-sm text-gray-400">Who will use the client portal? This is usually the owner or manager you talk to.</p>
            <div className="grid grid-cols-2 gap-3">
              <Field label="First name" required><Input value={f.firstName} onChange={set('firstName')} autoFocus name="firstName" /></Field>
              <Field label="Last name" required><Input value={f.lastName} onChange={set('lastName')} name="lastName" /></Field>
            </div>
            <Field label="Email" required hint="The secure invite link is emailed here."><Input type="email" inputMode="email" value={f.email} onChange={set('email')} name="email" /></Field>
            <Field label="Mobile phone" hint="Used to text them the access code."><Input type="tel" inputMode="numeric" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value.replace(/\D/g, '').slice(0, 10) })} placeholder="3015551234" name="phone" /></Field>
            <Field label="Role / title"><Input value={f.title} onChange={set('title')} placeholder="Owner, manager, front desk..." /></Field>
          </>
        )}

        {step === 1 && (
          <>
            <div className="grid grid-cols-2 gap-2">
              {['new', 'existing'].map((m) => (
                <button key={m} type="button" onClick={() => setF({ ...f, businessMode: m })}
                  className={cx('py-2.5 rounded-lg border font-semibold', f.businessMode === m ? 'border-blue-400 bg-blue-500/15' : 'border-gray-600 text-gray-400')}
                  disabled={m === 'existing' && businesses.length === 0}>
                  {m === 'new' ? 'New business' : `Existing (${businesses.length})`}
                </button>
              ))}
            </div>
            {f.businessMode === 'existing' ? (
              <Field label="Business" required>
                <Select value={f.businessId} onChange={set('businessId')}>
                  <option value="">Choose a business...</option>
                  {[...businesses].sort((a, b) => (a.businessName || '').localeCompare(b.businessName || '')).map((b) => (
                    <option key={b.id} value={b.id}>{b.businessName}{b.primaryLocation?.city ? ` (${b.primaryLocation.city})` : ''}</option>
                  ))}
                </Select>
              </Field>
            ) : (
              <>
                <Field label="Business name" required><Input value={f.businessName} onChange={set('businessName')} name="businessName" /></Field>
                <Field label="Type">
                  <Select value={f.businessType} onChange={set('businessType')}>
                    {BUSINESS_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                  </Select>
                </Field>
                <Field label="Street address"><Input value={f.address} onChange={set('address')} autoComplete="street-address" /></Field>
                <div className="grid grid-cols-6 gap-3">
                  <Field label="City" className="col-span-3"><Input value={f.city} onChange={set('city')} /></Field>
                  <Field label="State" className="col-span-1"><Input value={f.state} maxLength={2} onChange={(e) => setF({ ...f, state: e.target.value.toUpperCase() })} /></Field>
                  <Field label="ZIP" className="col-span-2"><Input inputMode="numeric" value={f.zip} onChange={(e) => setF({ ...f, zip: e.target.value.replace(/\D/g, '').slice(0, 5) })} /></Field>
                </div>
              </>
            )}
          </>
        )}

        {step === 2 && (
          <>
            <label className="flex items-center gap-3 p-3 bg-slate-800 rounded-lg cursor-pointer">
              <input type="checkbox" checked={f.addMachine} onChange={set('addMachine')} className="w-5 h-5" />
              <span><b>Add their machine now</b><br /><span className="text-sm text-gray-400">You can also add or link machines later from the Machines tab.</span></span>
            </label>
            {f.addMachine && (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Machine type">
                    <Select value={f.machineType} onChange={set('machineType')}>
                      {MACHINE_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                    </Select>
                  </Field>
                  <Field label="Status">
                    <Select value={f.machineStatus} onChange={set('machineStatus')}>
                      <option value="pending-install">Pending install</option>
                      <option value="active">Active (installed)</option>
                    </Select>
                  </Field>
                </div>
                <Field label="Spot in the building">
                  <Select value={f.facilityLocation} onChange={set('facilityLocation')}>
                    <option value="">Not decided yet</option>
                    {FACILITY_LOCATIONS.map((l) => <option key={l} value={l}>{l}</option>)}
                    <option value="custom">Other...</option>
                  </Select>
                </Field>
                {f.facilityLocation === 'custom' && <Input value={f.facilityCustom} onChange={set('facilityCustom')} placeholder="e.g. 2nd floor kitchen" />}
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Install date"><Input type="date" value={f.installDate} onChange={set('installDate')} /></Field>
                  <Field label="Contract end"><Input type="date" value={f.contractEndDate} onChange={set('contractEndDate')} /></Field>
                </div>
                <Field label="Machine ID" hint="Leave blank to generate one (VM...)."><Input value={f.machineId} onChange={set('machineId')} /></Field>
                <p className="text-xs text-gray-500">Address: {f.businessMode === 'existing' ? 'uses the business address on file' : 'uses the business address from the last step'}.</p>
              </>
            )}
          </>
        )}

        {step === 3 && (
          <>
            <div className="flex items-start gap-3 p-3 bg-blue-500/10 border border-blue-400/30 rounded-lg text-sm">
              <ShieldCheck className="w-5 h-5 text-blue-300 flex-shrink-0 mt-0.5" />
              <p>Every invite has a <b>one time link</b> (emailed) plus a <b>6 character access code</b>. Both are needed. Links expire in 7 days, lock after 5 wrong codes, and you can cancel or reissue them any time.</p>
            </div>
            <Field label="How should the client get the access code?">
              <div className="space-y-2">
                <label className={cx('flex gap-3 p-3 rounded-lg border cursor-pointer', f.codeDelivery === 'text' ? 'border-green-400 bg-green-500/10' : 'border-gray-600')}>
                  <input type="radio" name="cd" checked={f.codeDelivery === 'text'} onChange={() => setF({ ...f, codeDelivery: 'text' })} />
                  <span><b>I will text it to them</b> (recommended)<br /><span className="text-sm text-gray-400">Safer: someone who only has their email cannot get in. You get a one tap "Text the code" button next.</span></span>
                </label>
                <label className={cx('flex gap-3 p-3 rounded-lg border cursor-pointer', f.codeDelivery === 'email' ? 'border-yellow-400 bg-yellow-500/10' : 'border-gray-600')}>
                  <input type="radio" name="cd" checked={f.codeDelivery === 'email'} onChange={() => setF({ ...f, codeDelivery: 'email' })} />
                  <span><b>Put it in the email</b><br /><span className="text-sm text-gray-400">Easier, less secure. Use when you cannot text them.</span></span>
                </label>
              </div>
            </Field>
            {f.codeDelivery === 'text' && !f.phone && <p className="text-sm text-yellow-300">No phone number entered. You will need to send the code another way (copy button on the next screen).</p>}
            <Field label="Personal note in the email (optional)">
              <Textarea value={f.personalNote} onChange={set('personalNote')} placeholder="Great meeting you today! Here is your portal..." maxLength={1000} />
            </Field>
          </>
        )}

        {step === 4 && (
          <div className="space-y-3 text-sm">
            <Summary title="Contact" lines={[`${f.firstName} ${f.lastName}${f.title ? `, ${f.title}` : ''}`, f.email, fmtPhone(f.phone)]} onEdit={() => setStep(0)} />
            <Summary title="Business" lines={f.businessMode === 'existing'
              ? [selectedBusiness?.businessName, 'Existing business']
              : [f.businessName, [f.address, f.city, f.state, f.zip].filter(Boolean).join(', ')]} onEdit={() => setStep(1)} />
            <Summary title="Machine" lines={f.addMachine
              ? [MACHINE_TYPES.find((t) => t.value === f.machineType)?.label, f.facilityLocation === 'custom' ? f.facilityCustom : f.facilityLocation, f.machineStatus.replace('-', ' ')]
              : ['None for now']} onEdit={() => setStep(2)} />
            <Summary title="Access code" lines={[f.codeDelivery === 'text' ? 'You text it to them' : 'Included in the email']} onEdit={() => setStep(3)} />
            <p className="text-gray-400">Pressing the button creates the business{f.addMachine ? ' and machine' : ''}, and emails {f.firstName} their invite.</p>
          </div>
        )}

        <ErrorNote>{error}</ErrorNote>
      </div>
    </Modal>
  );
}

function Summary({ title, lines, onEdit }) {
  return (
    <div className="flex justify-between gap-3 p-3 bg-slate-800 rounded-lg">
      <div>
        <p className="text-xs uppercase tracking-wider text-gray-500">{title}</p>
        {lines.filter(Boolean).map((l, i) => <p key={i} className={i === 0 ? 'font-semibold' : 'text-gray-400'}>{l}</p>)}
      </div>
      <button type="button" onClick={onEdit} className="text-blue-400 text-sm self-start">Edit</button>
    </div>
  );
}

export { SuccessNote };
