// Landing pages for outreach email links.
//   /interested?t={token}  reached from https://innovend.net/i/{token} ("I'm interested" button)
//   /unsubscribe?t={token} reached from https://innovend.net/u/{token}
// Both confirm from the browser (JavaScript), so link scanners that pre-open every link in an
// email do not count as a click. See functions/outreach.js.
import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, ArrowRight, MailX, ClipboardList, Truck, Wrench } from 'lucide-react';
import { isOutreachToken, outreachAction, setOutreachToken } from '../services/outreach';

const tokenFromUrl = () => {
  try { const t = new URLSearchParams(window.location.search).get('t'); return isOutreachToken(t) ? t : ''; } catch { return ''; }
};

function Shell({ children }) {
  return (
    <div className="flex min-h-screen items-center justify-center px-4 pb-16 pt-28">
      <div className="w-full max-w-xl rounded-3xl border border-white/10 bg-slate-900/80 p-8 text-center shadow-2xl sm:p-10">{children}</div>
    </div>
  );
}

export function InterestPage({ onRequest, onHome }) {
  const [state, setState] = useState({ loading: true });
  const once = useRef(false);

  useEffect(() => {
    if (once.current) return;
    once.current = true;
    const t = tokenFromUrl();
    setOutreachToken(t);
    (t ? outreachAction('interest', t) : Promise.resolve({})).then((r) => setState({ loading: false, ...r }));
  }, []);

  const name = state.firstName ? `, ${state.firstName}` : '';
  return (
    <Shell>
      <CheckCircle2 className="mx-auto h-14 w-14 text-emerald-400" aria-hidden="true" />
      <h1 className="mt-5 text-3xl font-bold text-white">{state.loading ? 'One moment...' : `Thank you${name}!`}</h1>
      {!state.loading && (
        <>
          <p className="mt-4 text-lg text-slate-300">
            Anay, the owner of InnoVend, has your note{state.business ? ` for ${state.business}` : ''} and will reach out within 3 business days, usually much sooner.
          </p>
          <p className="mt-3 text-slate-400">You don't have to do any of the work. We handle the machine, the stocking and the upkeep, at no cost to you.</p>
          <div className="mt-8 grid gap-3 text-left sm:grid-cols-3">
            {[[ClipboardList, 'We talk briefly about your space'], [Truck, 'We install and stock the machine'], [Wrench, 'We keep it full, clean and working']].map(([Icon, label]) => (
              <div key={label} className="rounded-xl border border-white/10 bg-slate-800/60 p-3 text-sm text-slate-200">
                <Icon className="mb-1.5 h-5 w-5 text-cyan-300" aria-hidden="true" />{label}
              </div>
            ))}
          </div>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:justify-center">
            <button type="button" onClick={onRequest} className="inline-flex items-center justify-center gap-2 rounded-xl bg-cyan-400 px-6 py-3.5 font-semibold text-slate-950 hover:bg-cyan-300">
              Want it sooner? Share a few details (2 min) <ArrowRight className="h-4 w-4" />
            </button>
            <button type="button" onClick={onHome} className="rounded-xl border border-white/30 px-6 py-3.5 font-semibold text-white hover:bg-white/10">
              See the machines
            </button>
          </div>
          <p className="mt-6 text-sm text-slate-500">Questions right now? Tap the chat button in the corner.</p>
        </>
      )}
    </Shell>
  );
}

export function UnsubscribePage({ onHome }) {
  const [state, setState] = useState('ask'); // ask | working | done | error
  const [business, setBusiness] = useState('');
  const t = tokenFromUrl();

  useEffect(() => {
    if (t) outreachAction('lookup', t).then((r) => { if (r && r.business) setBusiness(r.business); if (r && r.unsubscribed) setState('done'); });
  }, [t]);

  const confirm = async () => {
    setState('working');
    const r = await outreachAction('unsubscribe', t);
    setState(r && r.ok ? 'done' : 'error');
  };

  return (
    <Shell>
      <MailX className="mx-auto h-12 w-12 text-slate-300" aria-hidden="true" />
      {state === 'done' ? (
        <>
          <h1 className="mt-5 text-2xl font-bold text-white">You're unsubscribed</h1>
          <p className="mt-3 text-slate-300">We won't email {business || 'you'} again. If you ever want a free machine, we're at hello@innovend.net.</p>
        </>
      ) : (
        <>
          <h1 className="mt-5 text-2xl font-bold text-white">Unsubscribe{business ? ` ${business}` : ''} from InnoVend emails?</h1>
          <p className="mt-3 text-slate-300">You won't receive any more outreach emails from us.</p>
          {!t && <p className="mt-3 text-rose-300">This link is incomplete. Reply to our email with "unsubscribe" and we'll remove you.</p>}
          {state === 'error' && <p className="mt-3 text-rose-300">Something went wrong. Please try again, or reply to our email with "unsubscribe".</p>}
          <button type="button" disabled={!t || state === 'working'} onClick={confirm}
            className="mt-7 rounded-xl bg-slate-200 px-6 py-3 font-semibold text-slate-950 hover:bg-white disabled:opacity-50">
            {state === 'working' ? 'Unsubscribing...' : 'Unsubscribe'}
          </button>
        </>
      )}
      <button type="button" onClick={onHome} className="mt-6 block w-full text-sm text-cyan-300 hover:text-cyan-200">Go to innovend.net</button>
    </Shell>
  );
}
