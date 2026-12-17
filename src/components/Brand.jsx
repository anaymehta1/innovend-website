import React, { useId } from 'react';

/** InnoVend mark: a simple vending machine glyph in the brand blue. */
export function LogoMark({ className = 'h-9 w-9' }) {
  // Each copy of the logo needs its own gradient id: if two share one and the first copy is
  // hidden (for example in a closed menu), browsers draw the others without the blue fill.
  const gid = `iv-mark-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  return (
    <svg viewBox="0 0 40 40" className={className} aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#38bdf8" />
          <stop offset="1" stopColor="#2563eb" />
        </linearGradient>
      </defs>
      <rect width="40" height="40" rx="10" fill={`url(#${gid})`} />
      <rect x="11" y="8" width="18" height="24" rx="2.5" fill="none" stroke="#fff" strokeWidth="2.2" />
      <rect x="14" y="11.5" width="8" height="11" rx="1" fill="#fff" opacity="0.9" />
      <circle cx="25.5" cy="13" r="1.3" fill="#fff" />
      <rect x="24.2" y="16" width="2.6" height="6.5" rx="1" fill="#fff" opacity="0.75" />
      <rect x="14" y="26" width="12" height="2.6" rx="1.3" fill="#fff" />
    </svg>
  );
}

export function Logo({ withLLC = false }) {
  return (
    <span className="flex items-center gap-2.5">
      <LogoMark />
      <span className="text-lg font-bold tracking-tight text-white">
        InnoVend{withLLC && <span className="font-medium text-slate-400"> LLC</span>}
      </span>
    </span>
  );
}
