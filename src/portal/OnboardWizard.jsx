// Admin: step by step "Onboard" wizard for new clients, more people at a client, and admins.
import React, { useMemo, useState } from 'react';
import { httpsCallable } from 'firebase/functions';
import { functions } from '../services/firebase';
import { busy } from '../components/BusyOverlay';
import { CheckCircle2, Copy, MessageSquare, Mail, ShieldCheck, ChevronLeft, ChevronRight, Link as LinkIcon, AlertTriangle, Building2, Users, Shield } from 'lucide-react';
import {
  Modal, Field, Input, Select, Textarea, Button, ErrorNote, SuccessNote, copyText, friendlyError, fmtPhone,
  MACHINE_TYPES, FACILITY_LOCATIONS, BUSINESS_TYPES, cx, MACHINE_ID_RE,
} from './ui';

const KINDS = [
  { id: 'new', icon: Building2, title: 'New client business', text: 'A new location getting a machine. Creates the business, the machine and their portal login.' },
  { id: 'existing', icon: Users, title: 'Another person at a client', text: 'A manager or staff member at a business you already serve.' },
  { id: 'admin', icon: Shield, title: 'Admin', text: 'Full access to this admin portal: clients, machines, requests and invites.' },
];
const stepsFor = (who) => (who === 'admin'
  ? ['Who', 'Contact', 'Security', 'Review']
  : ['Who', 'Contact', 'Business', 'Machine', 'Security', 'Review']);
const isEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v || '');

export function smsHref(phone, body) {
  const digits = String(phone || '').replace(/\D/g, '');
  // iOS and Android both accept "sms:<number>?&body=" well enough.
  return `sms:${digits ? `+1${digits}` : ''}?&body=${encodeURIComponent(body)}`;
}

export function InviteResult({ result, contact, onClose, onAnother }) {
  const [copied, setCopied] = useState('');
  const isAdmin = result.kind === 'admin';
  const byMe = result.linkDelivery !== 'email';
  const doCopy = async (what, text) => {
    if (await copyText(text)) {
      setCopied(what);
      setTimeout(() => setCopied(''), 2000);
    }
  };
  const share = async () => {
    try { await navigator.share({ text: result.smsText }); } catch { /* cancelled */ }
  };
  return (
    <div className="space-y-5">
      <div className="text-center">
        <CheckCircle2 className="w-14 h-14 text-green-400 mx-auto mb-2" />
        <h3 className="text-xl font-bold">{isAdmin ? 'Admin invite' : 'Invite'} ready for {contact.firstName}</h3>
        {result.emailSent ? (
          <p className="text-gray-400 text-sm mt-1">{byMe
            ? `We emailed ${contact.email} a heads up. Now send them the one time link below.`
            : `The one time link was emailed to ${contact.email}.`}</p>
        ) : (
          <p className="text-yellow-300 text-sm mt-1 flex items-center justify-center gap-1"><AlertTriangle className="w-4 h-4" /> {result.emailError || 'The email did not send.'}</p>
        )}
      </div>

      <div className="bg-slate-800 border border-blue-400/30 rounded-xl p-4">
        <p className="text-xs uppercase tracking-wider text-gray-400 mb-1">One time setup link</p>
        <p className="text-sm font-mono break-all text-cyan-300" data-testid="invite-link">{result.link}</p>
        <p className="text-xs text-gray-500 mt-2">Works once and expires {new Date(result.expiresAt).toLocaleDateString()}. When {contact.firstName} taps Start, a 6 digit activation code is emailed to them. If they leave the page they need a new link: press Resend on the Onboarding tab.</p>
      </div>

      <div className="grid sm:grid-cols-2 gap-3">
        {contact.phone ? (
          <a href={smsHref(contact.phone, result.smsText)} className="inline-flex items-center justify-center gap-2 px-4 py-3 rounded-lg font-semibold bg-green-600 hover:bg-green-700" data-testid="text-link">
            <MessageSquare className="w-4 h-4" /> Text the link to {fmtPhone(contact.phone)}
          </a>
        ) : typeof navigator !== 'undefined' && navigator.share ? (
          <Button onClick={share}><MessageSquare className="w-4 h-4" /> Share the link</Button>
        ) : null}
        <Button variant="secondary" onClick={() => doCopy('sms', result.smsText)}>
          <Copy className="w-4 h-4" /> {copied === 'sms' ? 'Copied!' : 'Copy message with link'}
        </Button>
        <Button variant="secondary" onClick={() => doCopy('link', result.link)}>
          <LinkIcon className="w-4 h-4" /> {copied === 'link' ? 'Copied!' : 'Copy link only'}
        </Button>
      </div>

      <div className="bg-slate-800/60 rounded-xl p-4 text-sm">
        <p className="font-semibold mb-2">What happens next</p>
        <ol className="list-decimal pl-5 space-y-1 text-gray-300">
          {byMe && <li>Send {contact.firstName} the link (buttons above).</li>}
          <li>They open it and tap Start. A 6 digit code is emailed to {contact.email}.</li>
          <li>They enter the code on the same page, then create a password.</li>
          <li>You get an email when they finish{isAdmin ? '. They sign in at the admin portal with a 2FA code each time.' : ', and they show up under Clients as active.'}</li>
        </ol>
      </div>

      <div className="flex flex-wrap gap-3 justify-end">
        {onAnother && <Button variant="ghost" onClick={onAnother}>Add another person</Button>}
        <Button onClick={onClose}>Done</Button>
      </div>
    </div>
  );
}

export default function OnboardWizard({ businesses = [], prefill = {}, onClose, onCreated }) {
  const blank = useMemo(() => ({
    who: prefill.kind === 'admin' ? 'admin' : prefill.businessId ? 'existing' : 'new',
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
    addMachine: !prefill.businessId,
    machineType: 'combo',
    facilityLocation: '',
    facilityCustom: '',
    machineStatus: 'pending-install',
    installDate: '',
    contractEndDate: '',
    machineId: '',
    linkDelivery: 'me',
    personalNote: '',
  }), [prefill]);

  const [f, setF] = useState(blank);
  const [step, setStep] = useState(0);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState(null);
  const set = (k) => (e) => setF((prev) => ({ ...prev, [k]: e?.target ? (e.target.type === 'checkbox' ? e.target.checked : e.target.value) : e }));

  const selectedBusiness = businesses.find((b) => b.id === f.businessId);
  const STEPS = stepsFor(f.who);
  const cur = STEPS[step];
  const isAdmin = f.who === 'admin';
  const pickWho = (who) => setF((prev) => ({ ...prev, who, businessMode: who === 'existing' ? 'existing' : 'new', addMachine: who === 'new' }));

  const stepError = () => {
    if (cur === 'Contact') {
      if (!f.firstName.trim() || !f.lastName.trim()) return 'Enter their first and last name.';
      if (!isEmail(f.email.trim())) return 'Enter a valid email. Their activation code is emailed there.';
      if (f.phone && f.phone.length !== 10) return 'Phone must be 10 digits (or leave it blank).';
    }
    if (cur === 'Business') {
      if (f.businessMode === 'existing' && !f.businessId) return 'Pick a business, or switch to "New business".';
      if (f.businessMode === 'new' && !f.businessName.trim()) return 'Enter the business name.';
      if (f.businessMode === 'new' && f.zip && !/^\d{5}$/.test(f.zip)) return 'ZIP must be 5 digits.';
    }
    if (cur === 'Machine' && f.addMachine && f.machineId && !MACHINE_ID_RE.test(f.machineId)) return 'Machine IDs look like VM123: "VM" and 3 to 5 numbers. Or leave it blank.';
    if (cur === 'Machine' && f.addMachine && f.facilityLocation === 'custom' && !f.facilityCustom.trim()) return 'Type the custom spot, or pick one from the list.';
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
    busy.show(isAdmin ? 'Creating the admin invite...' : 'Creating the invite and sending emails...');
    try {
      const create = httpsCallable(functions, 'createOnboardingInvite');
      const payload = {
        firstName: f.firstName.trim(),
        lastName: f.lastName.trim(),
        email: f.email.trim().toLowerCase(),
        phone: f.phone,
        title: f.title.trim(),
        kind: isAdmin ? 'admin' : 'client',
        linkDelivery: f.linkDelivery,
        personalNote: f.personalNote.trim(),
      };
      if (!isAdmin && f.businessMode === 'existing') payload.businessId = f.businessId;
      else if (!isAdmin) Object.assign(payload, { businessName: f.businessName.trim(), businessType: f.businessType, address: f.address.trim(), city: f.city.trim(), state: f.state, zip: f.zip.trim() });
      if (!isAdmin && f.addMachine) {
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
      busy.hide();
      setSaving(false);
    }
  };

  if (result) {
    return (
      <Modal title={isAdmin ? 'Admin invited' : 'Invite created'} onClose={onClose}>
        <InviteResult result={result} contact={f} onClose={onClose} onAnother={() => { setResult(null); setF(blank); setStep(0); }} />
      </Modal>
    );
  }

  const footer = (
    <>
      {step > 0 && <Button variant="ghost" onClick={() => { setError(''); setStep(step - 1); }}><ChevronLeft className="w-4 h-4" /> Back</Button>}
      {step < STEPS.length - 1
        ? <Button onClick={next}>Next <ChevronRight className="w-4 h-4" /></Button>
        : <Button variant="success" onClick={submit} loading={saving} data-testid="create-invite"><Mail className="w-4 h-4" /> Create invite</Button>}
    </>
  );

  return (
    <Modal title={isAdmin ? 'Add an admin' : 'Onboard'} subtitle={`Step ${step + 1} of ${STEPS.length}: ${cur}`} onClose={onClose} footer={footer}>
      {/* progress */}
      <div className="flex gap-1.5 mb-5" aria-hidden="true">
        {STEPS.map((s, i) => (
          <div key={s} className={cx('h-1.5 flex-1 rounded-full', i <= step ? 'bg-blue-400' : 'bg-slate-700')} />
        ))}
      </div>

      <div className="space-y-4">
        {cur === 'Who' && (
          <div className="space-y-2">
            <p className="text-sm text-gray-400">Who are you adding?</p>
            {KINDS.map((k) => (
              <button key={k.id} type="button" onClick={() => pickWho(k.id)} data-testid={`who-${k.id}`}
                disabled={k.id === 'existing' && businesses.length === 0}
                className={cx('w-full flex gap-3 p-3 rounded-lg border text-left disabled:opacity-40', f.who === k.id ? (k.id === 'admin' ? 'border-yellow-400 bg-yellow-500/10' : 'border-blue-400 bg-blue-500/15') : 'border-gray-600')}>
                <k.icon className="w-5 h-5 flex-shrink-0 mt-0.5" />
                <span><b>{k.title}</b><br /><span className="text-sm text-gray-400">{k.text}</span></span>
              </button>
            ))}
            {isAdmin && <p className="text-sm text-yellow-300 flex gap-2"><AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" /> Only add admins you fully trust. Every admin can see and change everything. You get an email when the invite is created and when they finish.</p>}
          </div>
        )}

        {cur === 'Contact' && (
          <>
            <p className="text-sm text-gray-400">{isAdmin ? 'Their email is where the activation code and every 2FA sign in code go.' : 'Who will use the client portal? This is usually the owner or manager you talk to.'}</p>
            <div className="grid grid-cols-2 gap-3">
              <Field label="First name" required><Input value={f.firstName} onChange={set('firstName')} autoFocus name="firstName" /></Field>
              <Field label="Last name" required><Input value={f.lastName} onChange={set('lastName')} name="lastName" /></Field>
            </div>
            <Field label="Email" required hint="Their activation code is emailed here. It becomes their sign in."><Input type="email" inputMode="email" value={f.email} onChange={set('email')} name="email" /></Field>
            <Field label="Mobile phone" hint="So you can text them the one time link."><Input type="tel" inputMode="numeric" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value.replace(/\D/g, '').slice(0, 10) })} placeholder="3015551234" name="phone" /></Field>
            <Field label="Role / title"><Input value={f.title} onChange={set('title')} placeholder="Owner, manager, front desk..." /></Field>
          </>
        )}

        {cur === 'Business' && (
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

        {cur === 'Machine' && (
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
                <Field label="Location description" hint={`Shows as ${f.machineId || 'VM123'} (${(f.facilityLocation === 'custom' ? f.facilityCustom : f.facilityLocation) || 'Entrance'}) everywhere.`}>
                  <Select value={f.facilityLocation} onChange={set('facilityLocation')}>
                    <option value="">Not decided yet</option>
                    {FACILITY_LOCATIONS.map((l) => <option key={l} value={l}>{l}</option>)}
                    <option value="custom">Other...</option>
                  </Select>
                </Field>
                {f.facilityLocation === 'custom' && <Input value={f.facilityCustom} onChange={set('facilityCustom')} placeholder="e.g. 2nd floor kitchen" maxLength={40} />}
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Install date"><Input type="date" value={f.installDate} onChange={set('installDate')} /></Field>
                  <Field label="Contract end"><Input type="date" value={f.contractEndDate} onChange={set('contractEndDate')} /></Field>
                </div>
                <Field label="Machine ID" hint="Leave blank and the next number is given automatically (like VM123)."><Input value={f.machineId} onChange={(e) => setF({ ...f, machineId: e.target.value.toUpperCase().replace(/\s/g, '') })} className="font-mono" placeholder="Automatic" /></Field>
                <p className="text-xs text-gray-500">Address: {f.businessMode === 'existing' ? 'uses the business address on file' : 'uses the business address from the last step'}.</p>
              </>
            )}
          </>
        )}

        {cur === 'Security' && (
          <>
            <div className="flex items-start gap-3 p-3 bg-blue-500/10 border border-blue-400/30 rounded-lg text-sm">
              <ShieldCheck className="w-5 h-5 text-blue-300 flex-shrink-0 mt-0.5" />
              <p>{f.firstName || 'They'} get a <b>one time link</b>. When they open it and tap Start, the link is used up and a <b>6 digit activation code</b> is emailed to them. They must enter it on that same page within 15 minutes, then set a password. If they leave or refresh, they need a new link. 5 wrong codes locks the invite. Links expire in 7 days.</p>
            </div>
            <Field label="How should they get the link?">
              <div className="space-y-2">
                <label className={cx('flex gap-3 p-3 rounded-lg border cursor-pointer', f.linkDelivery === 'me' ? 'border-green-400 bg-green-500/10' : 'border-gray-600')}>
                  <input type="radio" name="ld" checked={f.linkDelivery === 'me'} onChange={() => setF({ ...f, linkDelivery: 'me' })} />
                  <span><b>I will text or send it myself</b> (recommended)<br /><span className="text-sm text-gray-400">Most secure: the link and the code travel separately, so someone with only their email cannot get in. We still email them a short heads up.</span></span>
                </label>
                <label className={cx('flex gap-3 p-3 rounded-lg border cursor-pointer', f.linkDelivery === 'email' ? 'border-yellow-400 bg-yellow-500/10' : 'border-gray-600')}>
                  <input type="radio" name="ld" checked={f.linkDelivery === 'email'} onChange={() => setF({ ...f, linkDelivery: 'email' })} />
                  <span><b>Email the link for me</b><br /><span className="text-sm text-gray-400">Easier. Use when you cannot text them.</span></span>
                </label>
              </div>
            </Field>
            {f.linkDelivery === 'me' && !f.phone && <p className="text-sm text-yellow-300">No phone number entered. You can still copy or share the link on the next screen.</p>}
            <Field label="Personal note in the email (optional)">
              <Textarea value={f.personalNote} onChange={set('personalNote')} placeholder={isAdmin ? 'Welcome to the team!' : 'Great meeting you today! Here is your portal...'} maxLength={1000} />
            </Field>
          </>
        )}

        {cur === 'Review' && (
          <div className="space-y-3 text-sm">
            <Summary title="Adding" lines={[KINDS.find((k) => k.id === f.who)?.title]} onEdit={() => setStep(0)} />
            <Summary title="Contact" lines={[`${f.firstName} ${f.lastName}${f.title ? `, ${f.title}` : ''}`, f.email, fmtPhone(f.phone)]} onEdit={() => setStep(1)} />
            {!isAdmin && <Summary title="Business" lines={f.businessMode === 'existing'
              ? [selectedBusiness?.businessName, 'Existing business']
              : [f.businessName, [f.address, f.city, f.state, f.zip].filter(Boolean).join(', ')]} onEdit={() => setStep(2)} />}
            {!isAdmin && <Summary title="Machine" lines={f.addMachine
              ? [MACHINE_TYPES.find((t) => t.value === f.machineType)?.label, f.facilityLocation === 'custom' ? f.facilityCustom : f.facilityLocation, f.machineStatus.replace('-', ' ')]
              : ['None for now']} onEdit={() => setStep(3)} />}
            <Summary title="One time link" lines={[f.linkDelivery === 'me' ? 'You text or send it yourself' : 'Emailed for you', 'Activation code emailed when they open it']} onEdit={() => setStep(STEPS.indexOf('Security'))} />
            <p className="text-gray-400">{isAdmin
              ? `Pressing the button creates an admin invite for ${f.firstName}. Nothing has admin access until they finish setup.`
              : `Pressing the button ${f.businessMode === 'new' ? 'creates the business' : 'adds them to the business'}${f.addMachine ? ' and machine' : ''}, and gives you their one time link.`}</p>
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
