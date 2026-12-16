// Shown for any address the site does not know (old links, typos). Hosting still serves the
// app for every path, so this page also tells search engines not to index it.
import React, { useEffect } from 'react';
import { Compass, ArrowRight } from 'lucide-react';

export default function NotFound({ onHome, onRequest }) {
  useEffect(() => {
    const title = document.title;
    document.title = 'Page not found | InnoVend';
    const meta = document.createElement('meta');
    meta.name = 'robots'; meta.content = 'noindex';
    document.head.appendChild(meta);
    return () => { document.title = title; meta.remove(); };
  }, []);
  return (
    <div className="flex min-h-screen items-center justify-center px-4 pb-16 pt-28" data-testid="not-found">
      <div className="w-full max-w-xl rounded-3xl border border-white/10 bg-slate-900/80 p-8 text-center shadow-2xl sm:p-10">
        <Compass className="mx-auto h-14 w-14 text-cyan-300" aria-hidden="true" />
        <h1 className="mt-5 text-3xl font-bold text-white">We couldn&apos;t find that page</h1>
        <p className="mt-3 text-slate-300">The link may be old or mistyped. Everything about free vending machines for your business is on our home page.</p>
        <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
          <button type="button" onClick={onHome} className="inline-flex items-center justify-center gap-2 rounded-xl bg-cyan-400 px-6 py-3.5 font-semibold text-slate-950 hover:bg-cyan-300">
            Go to the home page <ArrowRight className="h-5 w-5" />
          </button>
          <button type="button" onClick={onRequest} className="inline-flex items-center justify-center rounded-xl border border-white/15 px-6 py-3.5 font-semibold text-white hover:bg-white/5">
            Request a Free Machine
          </button>
        </div>
      </div>
    </div>
  );
}
