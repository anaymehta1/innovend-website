// Site-wide "working on it" card: a small centered box with a spinner, what is happening,
// and a progress bar when the steps are known. Lives at the top of the app, so it stays
// visible even when the form underneath re-renders.
import React, { useEffect, useState } from 'react';

let current = null;
const listeners = new Set();
const emit = () => listeners.forEach((fn) => fn(current));

export const busy = {
  /** label: what is happening. step/total (optional): e.g. 2 of 3. */
  show(label, step, total) { current = { label, step, total }; emit(); },
  hide() { current = null; emit(); },
};

/** Runs fn with the overlay up. fn gets a progress(label, step, total) callback. */
export async function withBusy(label, fn, total) {
  busy.show(label, total ? 1 : undefined, total);
  try {
    return await fn((l, s, t) => busy.show(l, s, t || total));
  } finally {
    busy.hide();
  }
}

export function BusyOverlay() {
  const [s, setS] = useState(current);
  useEffect(() => {
    listeners.add(setS);
    return () => listeners.delete(setS);
  }, []);
  if (!s) return null;
  const pct = s.total ? Math.round((Math.min(s.step, s.total) / s.total) * 100) : null;
  return (
    <div className="fixed inset-0 z-[200] bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-4" role="status" aria-live="polite" data-testid="busy-overlay">
      <div className="w-64 bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl p-5 text-center">
        <div className="w-10 h-10 mx-auto mb-3 rounded-full border-4 border-slate-700 border-t-cyan-400 animate-spin" />
        <p className="font-semibold text-white text-sm">{s.label}</p>
        <div className="mt-3 h-1.5 rounded-full bg-slate-800 overflow-hidden">
          {pct === null
            ? <div className="h-full w-1/3 bg-cyan-400 rounded-full animate-[busyslide_1.2s_ease-in-out_infinite]" />
            : <div className="h-full bg-cyan-400 rounded-full transition-all duration-300" style={{ width: `${pct}%` }} />}
        </div>
        {pct !== null && <p className="text-xs text-gray-400 mt-2">Step {s.step} of {s.total}</p>}
      </div>
      <style>{'@keyframes busyslide{0%{transform:translateX(-100%)}100%{transform:translateX(300%)}}'}</style>
    </div>
  );
}
