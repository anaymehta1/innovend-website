// "Request a Refund" form. Opened from the footer link, or straight away from the QR code on a
// machine sign (https://innovend.net/refund?m=westleigh). Saved to Firestore (refundRequests);
// optional photos go to Storage at refunds/{requestId}/{n}.jpg after the request is saved
// (storage.rules only allows that for a fresh request that said it has that many photos).
import React, { useId, useRef, useState } from 'react';
import { Camera, CheckCircle2, X } from 'lucide-react';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { ref as storageRef, uploadBytes } from 'firebase/storage';
import { Turnstile } from '@marsidev/react-turnstile';
import { db } from '../services/db';
import { storage } from '../services/storage';
import { busy } from './BusyOverlay';
import { Dialog } from './AuthModals';
import { isEmail } from '../utils/validate';

const TURNSTILE_SITE_KEY = import.meta.env.VITE_TURNSTILE_SITE_KEY;
const MAX_PHOTOS = 3;
const MAX_SIDE = 1600; // photos are shrunk in the browser before upload

// Machine signs carry ?m=<place> so the location is filled in for the customer.
const REFUND_PLACES = { westleigh: 'Westleigh pool' };

const PROBLEMS = [
  ['no-vend', "Paid, but nothing came out"],
  ['double-charge', 'Charged more than once'],
  ['wrong-item', 'Got the wrong item'],
  ['stuck', 'Item got stuck'],
  ['bad-item', 'Item was damaged or expired'],
  ['other', 'Something else'],
];
const PAYMENTS = [['card', 'Credit or debit card'], ['apple-pay', 'Apple Pay'], ['google-pay', 'Google Pay'], ['cash', 'Cash or coins']];

const field = 'w-full rounded-lg border border-slate-700 bg-slate-800 px-4 py-3 text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none';
const label = 'mb-2 block text-sm font-medium text-slate-200';

const placeFromUrl = () => {
  try { return REFUND_PLACES[new URLSearchParams(window.location.search).get('m')] || ''; } catch { return ''; }
};
const nowLocal = () => {
  const d = new Date(Date.now() - new Date().getTimezoneOffset() * 60000);
  return d.toISOString().slice(0, 16);
};

async function shrink(file) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close?.();
  const blob = await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.8));
  if (!blob) throw new Error('photo');
  return { blob, url: URL.createObjectURL(blob) };
}

export default function RefundModal({ onClose }) {
  const uid = useId();
  const [f, setF] = useState({
    name: '', email: '', phone: '', location: placeFromUrl(), machineId: '', purchasedAt: nowLocal(),
    item: '', amount: '', payment: 'card', cardLast4: '', problem: 'no-vend', details: '',
  });
  const [photos, setPhotos] = useState([]);
  const [photoMsg, setPhotoMsg] = useState('');
  const [token, setToken] = useState('');
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState(null);
  const captchaRef = useRef(null);
  const set = (k) => (e) => setF((p) => ({ ...p, [k]: e.target.value }));

  const amountOk = /^\d{1,3}(\.\d{1,2})?$/.test(f.amount.replace(/^\$/, '').trim());
  const last4Ok = !f.cardLast4 || /^\d{4}$/.test(f.cardLast4);
  const ok = f.name.trim() && isEmail(f.email) && f.location.trim() && f.item.trim() && amountOk && f.purchasedAt && last4Ok
    && (f.problem !== 'other' || f.details.trim().length >= 5);
  const canSend = ok && (token || !TURNSTILE_SITE_KEY) && !sending;

  const addPhotos = async (e) => {
    const files = [...(e.target.files || [])];
    e.target.value = '';
    setPhotoMsg('');
    const room = MAX_PHOTOS - photos.length;
    if (files.length > room) setPhotoMsg(`Up to ${MAX_PHOTOS} photos. If you have more, email them to hello@innovend.net with your reference number.`);
    const added = [];
    for (const file of files.slice(0, room)) {
      try { added.push(await shrink(file)); } catch { setPhotoMsg('One photo could not be read. Try a screenshot or a JPEG instead.'); }
    }
    setPhotos((p) => [...p, ...added]);
  };
  const removePhoto = (i) => setPhotos((p) => { URL.revokeObjectURL(p[i].url); return p.filter((_, j) => j !== i); });

  const submit = async (e) => {
    e.preventDefault();
    if (!canSend) return;
    setSending(true); setError('');
    busy.show('Sending your refund request...');
    try {
      const ref = await addDoc(collection(db, 'refundRequests'), {
        name: f.name.trim().slice(0, 80),
        email: f.email.trim().slice(0, 200),
        phone: f.phone.replace(/[^\d+]/g, '').slice(0, 15),
        location: f.location.trim().slice(0, 120),
        machineId: f.machineId.trim().toUpperCase().slice(0, 20),
        purchasedAt: f.purchasedAt.slice(0, 16),
        item: f.item.trim().slice(0, 120),
        amount: f.amount.replace(/^\$/, '').trim().slice(0, 7),
        payment: f.payment,
        cardLast4: f.payment === 'cash' ? '' : f.cardLast4,
        problem: f.problem,
        details: f.details.trim().slice(0, 2000),
        photoCount: photos.length,
        turnstileToken: token,
        submittedAt: serverTimestamp(),
        status: 'new',
      });
      let failed = 0;
      for (let i = 0; i < photos.length; i++) {
        try {
          await uploadBytes(storageRef(storage, `refunds/${ref.id}/${i + 1}.jpg`), photos[i].blob, { contentType: 'image/jpeg' });
        } catch { failed++; }
      }
      setDone({ code: ref.id.slice(0, 6).toUpperCase(), failed });
    } catch {
      setError('Could not send your request. Please try again, or email hello@innovend.net.');
      try { captchaRef.current?.reset(); } catch { /* ignore */ }
      setToken('');
    } finally {
      busy.hide();
      setSending(false);
    }
  };

  if (done) {
    return (
      <Dialog title="Refund Request Sent" onClose={onClose} testId="refund-modal">
        <div className="text-center" role="status">
          <CheckCircle2 className="mx-auto h-14 w-14 text-emerald-400" aria-hidden="true" />
          <p className="mt-4 text-lg font-semibold text-white">Thank you. We got your request.</p>
          <p className="mt-2 text-slate-300">Your reference number is <strong className="text-cyan-300" data-testid="refund-code">{done.code}</strong>. We sent a copy to {f.email.trim()} and will reply within 3 business days.</p>
          {done.failed > 0 && (
            <p className="mt-3 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-200">
              {done.failed === photos.length ? 'Your photos' : 'One or more photos'} did not upload. Please email them to hello@innovend.net with reference {done.code}.
            </p>
          )}
          <button type="button" onClick={onClose} className="mt-6 w-full rounded-lg bg-cyan-400 py-3 font-semibold text-slate-950 hover:bg-cyan-300">Done</button>
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog title="Request a Refund" onClose={onClose} wide testId="refund-modal">
      <form onSubmit={submit} className="space-y-5" noValidate>
        <p className="text-sm text-slate-300">Sorry about that. Tell us what happened and we will make it right. We reply within 3 business days.</p>
        {error && <div role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-300">{error}</div>}

        <fieldset>
          <legend className={label}>What went wrong? *</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {PROBLEMS.map(([v, l]) => (
              <button key={v} type="button" aria-pressed={f.problem === v} onClick={() => setF((p) => ({ ...p, problem: v }))}
                className={`rounded-lg border px-4 py-3 text-left text-sm transition ${f.problem === v ? 'border-cyan-400 bg-cyan-400/10 text-white' : 'border-slate-700 bg-slate-800 text-slate-300 hover:border-slate-500'}`}>{l}</button>
            ))}
          </div>
        </fieldset>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor={`${uid}-item`} className={label}>Item you paid for *</label>
            <input id={`${uid}-item`} value={f.item} maxLength={120} onChange={set('item')} className={field} placeholder="e.g. Coca-Cola" />
          </div>
          <div>
            <label htmlFor={`${uid}-amt`} className={label}>Amount paid *</label>
            <input id={`${uid}-amt`} inputMode="decimal" value={f.amount} maxLength={7} onChange={set('amount')} className={field} placeholder="2.25" />
            {f.amount && !amountOk && <p className="mt-1 text-xs text-red-400">Enter the amount in dollars, like 2.25.</p>}
          </div>
          <div>
            <label htmlFor={`${uid}-when`} className={label}>When did it happen? *</label>
            <input id={`${uid}-when`} type="datetime-local" value={f.purchasedAt} max={nowLocal()} onChange={set('purchasedAt')} className={field} />
          </div>
          <div>
            <label htmlFor={`${uid}-pay`} className={label}>How did you pay? *</label>
            <select id={`${uid}-pay`} value={f.payment} onChange={set('payment')} className={field}>
              {PAYMENTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor={`${uid}-loc`} className={label}>Where is the machine? *</label>
            <input id={`${uid}-loc`} value={f.location} maxLength={120} onChange={set('location')} className={field} placeholder="Business or place name" />
          </div>
          <div>
            <label htmlFor={`${uid}-mid`} className={label}>Machine ID (on the sign, optional)</label>
            <input id={`${uid}-mid`} value={f.machineId} maxLength={20} onChange={set('machineId')} className={field} placeholder="e.g. VM001" />
          </div>
          {f.payment !== 'cash' && (
            <div>
              <label htmlFor={`${uid}-l4`} className={label}>Last 4 digits of the card (optional)</label>
              <input id={`${uid}-l4`} inputMode="numeric" autoComplete="off" value={f.cardLast4} maxLength={4} onChange={(e) => setF((p) => ({ ...p, cardLast4: e.target.value.replace(/\D/g, '') }))} className={field} placeholder="1234" />
              <p className="mt-1 text-xs text-slate-400">Helps us find your charge. Never enter the full card number.</p>
            </div>
          )}
        </div>

        <div>
          <label htmlFor={`${uid}-det`} className={label}>Anything else we should know?{f.problem === 'other' ? ' *' : ' (optional)'}</label>
          <textarea id={`${uid}-det`} value={f.details} maxLength={2000} rows={3} onChange={set('details')} className={`${field} resize-none`} placeholder="What happened?" />
        </div>

        <div>
          <p className={label}>Photos (optional, up to {MAX_PHOTOS})</p>
          <p className="mb-3 text-xs text-slate-400">A photo of the machine or a screenshot of the charge helps us sort it out faster.</p>
          <div className="flex flex-wrap gap-3">
            {photos.map((p, i) => (
              <div key={p.url} className="relative">
                <img src={p.url} alt={`Photo ${i + 1}`} className="h-20 w-20 rounded-lg object-cover" />
                <button type="button" onClick={() => removePhoto(i)} aria-label={`Remove photo ${i + 1}`} className="absolute -right-2 -top-2 rounded-full bg-slate-700 p-1 text-white hover:bg-slate-600"><X className="h-3.5 w-3.5" /></button>
              </div>
            ))}
            {photos.length < MAX_PHOTOS && (
              <label className="flex h-20 w-20 cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-slate-600 text-xs text-slate-300 hover:border-cyan-400">
                <Camera className="h-5 w-5" /> Add
                <input type="file" accept="image/*" multiple onChange={addPhotos} className="sr-only" data-testid="refund-photos" />
              </label>
            )}
          </div>
          {photoMsg && <p className="mt-2 text-xs text-amber-300">{photoMsg}</p>}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor={`${uid}-name`} className={label}>Your name *</label>
            <input id={`${uid}-name`} autoComplete="name" value={f.name} maxLength={80} onChange={set('name')} className={field} />
          </div>
          <div>
            <label htmlFor={`${uid}-email`} className={label}>Email *</label>
            <input id={`${uid}-email`} type="email" autoComplete="email" value={f.email} maxLength={200} onChange={set('email')} className={field} placeholder="you@email.com" />
            {f.email && !isEmail(f.email) && <p className="mt-1 text-xs text-red-400">Please enter a valid email.</p>}
          </div>
          <div>
            <label htmlFor={`${uid}-ph`} className={label}>Phone (optional)</label>
            <input id={`${uid}-ph`} type="tel" autoComplete="tel" value={f.phone} maxLength={20} onChange={set('phone')} className={field} />
          </div>
        </div>

        {TURNSTILE_SITE_KEY && (
          <Turnstile ref={captchaRef} siteKey={TURNSTILE_SITE_KEY} onSuccess={setToken} onError={() => setToken('')} onExpire={() => setToken('')} options={{ theme: 'dark' }} />
        )}

        <div className="flex gap-3">
          <button type="button" onClick={onClose} className="flex-1 rounded-lg bg-slate-700 py-3 font-semibold text-white hover:bg-slate-600">Cancel</button>
          <button type="submit" disabled={!canSend} data-testid="refund-submit" className={`flex-1 rounded-lg py-3 font-semibold transition ${canSend ? 'bg-cyan-400 text-slate-950 hover:bg-cyan-300' : 'cursor-not-allowed bg-slate-700 text-slate-400'}`}>
            {sending ? 'Sending...' : 'Send Request'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
