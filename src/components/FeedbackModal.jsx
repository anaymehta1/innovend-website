// "Report a website issue" form. Saved to Firestore (feedback); the admin Feedback inbox reads it.
import React, { useEffect, useId, useRef, useState } from 'react';
import { Bug, CheckCircle2, HelpCircle, Lightbulb, MessageSquare } from 'lucide-react';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { db } from '../services/firebase';
import { useAuth } from '../contexts/AuthContext';
import { busy } from './BusyOverlay';
import { Dialog } from './AuthModals';
import { isEmail } from '../utils/validate';

const TYPES = [
  { value: 'bug', label: 'Something is broken', icon: Bug },
  { value: 'feature', label: 'Suggestion', icon: Lightbulb },
  { value: 'question', label: 'Question', icon: HelpCircle },
  { value: 'other', label: 'Other', icon: MessageSquare },
];

const field = 'w-full rounded-lg border border-slate-700 bg-slate-800 px-4 py-3 text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none';

export default function FeedbackModal({ onClose }) {
  const { user, userProfile } = useAuth();
  const [type, setType] = useState('bug');
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [status, setStatus] = useState('');
  const [sending, setSending] = useState(false);
  const timer = useRef(null);
  const uid = useId();
  useEffect(() => () => clearTimeout(timer.current), []);

  const descOk = description.trim().length >= 10;
  const emailOk = !contactEmail || isEmail(contactEmail);
  const canSend = descOk && emailOk && !sending && status !== 'sent';

  const submit = async (e) => {
    e.preventDefault();
    if (!canSend) return;
    setSending(true);
    setStatus('');
    busy.show('Sending your report...');
    try {
      const email = (userProfile?.email || contactEmail || '').trim().slice(0, 200);
      await addDoc(collection(db, 'feedback'), {
        type,
        subject: subject.trim().slice(0, 200),
        description: description.trim().slice(0, 5000),
        contactEmail: contactEmail.trim().slice(0, 200),
        userId: user?.uid || null,
        userEmail: email,
        submittedAt: serverTimestamp(),
        timestamp: serverTimestamp(),
        status: 'new',
        userAgent: navigator.userAgent.slice(0, 400),
        url: window.location.href.slice(0, 500),
      });
      setStatus('sent');
      timer.current = setTimeout(onClose, 2200);
    } catch {
      setStatus('Could not send your report. Please try again, or email hello@innovend.net.');
    } finally {
      busy.hide();
      setSending(false);
    }
  };

  return (
    <Dialog title="Report a Website Issue" onClose={onClose} wide testId="feedback-modal">
      <form onSubmit={submit} className="space-y-5" noValidate>
        {status === 'sent' && (
          <div role="status" className="flex items-center gap-2 rounded-lg border border-green-500/30 bg-green-500/10 p-4 text-green-300">
            <CheckCircle2 className="h-5 w-5" /> Thank you. Your report was sent.
          </div>
        )}
        {status && status !== 'sent' && <div role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-300">{status}</div>}

        <fieldset>
          <legend className="mb-2 text-sm font-medium text-slate-200">What is this about?</legend>
          <div className="grid grid-cols-2 gap-3">
            {TYPES.map(({ value, label, icon: Icon }) => (
              <button
                key={value}
                type="button"
                aria-pressed={type === value}
                onClick={() => setType(value)}
                className={`flex items-center gap-2 rounded-lg border px-4 py-3 text-left text-sm transition ${type === value ? 'border-cyan-400 bg-cyan-400/10 text-white' : 'border-slate-700 bg-slate-800 text-slate-300 hover:border-slate-500'}`}
              >
                <Icon className="h-4 w-4 flex-shrink-0 text-cyan-300" /> {label}
              </button>
            ))}
          </div>
        </fieldset>

        <div>
          <label htmlFor={`${uid}-s`} className="mb-2 block text-sm font-medium text-slate-200">Subject (optional)</label>
          <input id={`${uid}-s`} value={subject} maxLength={200} onChange={(e) => setSubject(e.target.value)} className={field} placeholder="A short summary" />
        </div>
        <div>
          <label htmlFor={`${uid}-d`} className="mb-2 block text-sm font-medium text-slate-200">Details *</label>
          <textarea id={`${uid}-d`} value={description} maxLength={5000} rows={6} onChange={(e) => setDescription(e.target.value)} className={`${field} resize-none`} placeholder="What happened, and what page were you on?" />
          <p className="mt-1 text-xs text-slate-400">{descOk ? `${description.trim().length} characters` : `At least 10 characters (${description.trim().length} so far)`}</p>
        </div>
        {!user && (
          <div>
            <label htmlFor={`${uid}-e`} className="mb-2 block text-sm font-medium text-slate-200">Your email (optional, if you would like a reply)</label>
            <input id={`${uid}-e`} type="email" autoComplete="email" value={contactEmail} maxLength={200} onChange={(e) => setContactEmail(e.target.value)} className={field} placeholder="you@business.com" />
            {!emailOk && <p className="mt-1 text-xs text-red-400">Please enter a valid email, or leave it blank.</p>}
          </div>
        )}
        <div className="flex gap-3">
          <button type="button" onClick={onClose} className="flex-1 rounded-lg bg-slate-700 py-3 font-semibold text-white hover:bg-slate-600">Cancel</button>
          <button type="submit" disabled={!canSend} className={`flex-1 rounded-lg py-3 font-semibold transition ${canSend ? 'bg-cyan-400 text-slate-950 hover:bg-cyan-300' : 'cursor-not-allowed bg-slate-700 text-slate-400'}`}>
            {sending ? 'Sending...' : 'Send Report'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
