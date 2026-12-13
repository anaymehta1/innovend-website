// Top bar for every page.
//  - Public site: section links with a scroll-synced highlight, Log in, Request a machine.
//  - Client / admin portal: no section highlight at all (being in a portal is not "Home");
//    instead the bar names the portal you are in and offers a way back to the website.
import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, Menu, X, LayoutDashboard, Shield, LogOut, ArrowLeft } from 'lucide-react';
import { Logo } from './Brand';

const NAV_SECTIONS = [
  { id: 'about', label: 'About' },
  { id: 'services', label: 'Services' },
  { id: 'machines', label: 'Machines' },
  { id: 'products', label: 'Products' },
  { id: 'faq', label: 'FAQ' },
];

const cx = (...p) => p.filter(Boolean).join(' ');

export default function SiteNav({
  view, // 'public' | 'dashboard' | 'admin' | 'welcome'
  activeSection,
  onSection,
  onRequest,
  onLogin,
  onPortal,
  onSignOut,
  isAuthenticated,
  isAdmin,
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const accountRef = useRef(null);
  const navRef = useRef(null);

  // Close menus on outside click and on Escape.
  useEffect(() => {
    const onDown = (e) => {
      if (accountRef.current && !accountRef.current.contains(e.target)) setAccountOpen(false);
      if (navRef.current && !navRef.current.contains(e.target)) setMenuOpen(false);
    };
    const onKey = (e) => { if (e.key === 'Escape') { setAccountOpen(false); setMenuOpen(false); } };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, []);

  const inPortal = view === 'dashboard' || view === 'admin';
  const portalLabel = view === 'admin' ? 'Admin Portal' : 'Client Portal';
  const go = (id) => (e) => { e.preventDefault(); setMenuOpen(false); onSection(id); };
  const close = (fn) => () => { setMenuOpen(false); setAccountOpen(false); fn(); };

  const accountMenu = isAuthenticated && (
    <div className="relative" ref={accountRef}>
      <button
        type="button"
        onClick={() => setAccountOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={accountOpen}
        className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 px-3 py-2 text-sm font-medium text-slate-200 hover:bg-white/5 hover:text-white"
      >
        My Account <ChevronDown className={cx('h-4 w-4 transition-transform', accountOpen && 'rotate-180')} />
      </button>
      {accountOpen && (
        <div role="menu" className="absolute right-0 mt-2 w-52 overflow-hidden rounded-xl border border-white/10 bg-slate-900 py-1 shadow-2xl">
          {!isAdmin && (
            <button role="menuitem" type="button" onClick={close(() => onPortal('dashboard'))} className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm text-slate-200 hover:bg-white/5">
              <LayoutDashboard className="h-4 w-4 text-cyan-300" /> Client Portal
            </button>
          )}
          {isAdmin && (
            <button role="menuitem" type="button" onClick={close(() => onPortal('admin'))} className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm text-slate-200 hover:bg-white/5">
              <Shield className="h-4 w-4 text-cyan-300" /> Admin Portal
            </button>
          )}
          <div className="my-1 border-t border-white/10" />
          <button role="menuitem" type="button" onClick={close(onSignOut)} className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm text-red-300 hover:bg-white/5">
            <LogOut className="h-4 w-4" /> Log Out
          </button>
        </div>
      )}
    </div>
  );

  return (
    <nav ref={navRef} className="fixed inset-x-0 top-0 z-50 border-b border-white/10 bg-slate-950/85 backdrop-blur-md" aria-label="Main">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        <div className="flex min-w-0 items-center gap-3">
          <a href="/" onClick={go('home')} className="flex items-center gap-2.5 rounded-lg" aria-label="InnoVend home">
            <Logo />
          </a>
          {inPortal && (
            <span className="hidden items-center gap-1.5 rounded-full border border-cyan-400/30 bg-cyan-400/10 px-3 py-1 text-xs font-semibold text-cyan-200 sm:inline-flex" data-testid="portal-indicator">
              {view === 'admin' ? <Shield className="h-3.5 w-3.5" /> : <LayoutDashboard className="h-3.5 w-3.5" />} {portalLabel}
            </span>
          )}
        </div>

        {view === 'public' && (
          <ul className="hidden items-center gap-1 lg:flex">
            {NAV_SECTIONS.map((s) => {
              const active = activeSection === s.id;
              return (
                <li key={s.id}>
                  <a
                    href={`#${s.id}`}
                    onClick={go(s.id)}
                    aria-current={active ? 'location' : undefined}
                    data-active={active ? 'true' : 'false'}
                    className={cx(
                      'relative rounded-md px-3 py-2 text-sm font-medium transition-colors',
                      active ? 'text-white' : 'text-slate-400 hover:text-white',
                    )}
                  >
                    {s.label}
                    <span className={cx('absolute inset-x-3 -bottom-[13px] h-0.5 rounded-full bg-cyan-400 transition-opacity', active ? 'opacity-100' : 'opacity-0')} />
                  </a>
                </li>
              );
            })}
          </ul>
        )}

        <div className="hidden items-center gap-2 md:flex">
          {inPortal && (
            <button type="button" onClick={() => onSection('home')} className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium text-slate-300 hover:bg-white/5 hover:text-white">
              <ArrowLeft className="h-4 w-4" /> Back to Website
            </button>
          )}
          {view === 'public' && !isAuthenticated && (
            <button type="button" onClick={onLogin} className="rounded-lg px-3 py-2 text-sm font-medium text-slate-300 hover:bg-white/5 hover:text-white">
              Client Log In
            </button>
          )}
          {view === 'public' && isAuthenticated && (
            <button type="button" onClick={() => onPortal(isAdmin ? 'admin' : 'dashboard')} className="rounded-lg px-3 py-2 text-sm font-medium text-slate-300 hover:bg-white/5 hover:text-white">
              {isAdmin ? 'Admin Portal' : 'My Portal'}
            </button>
          )}
          {view === 'public' && (
            <button type="button" onClick={onRequest} className="rounded-lg bg-cyan-400 px-4 py-2 text-sm font-semibold text-slate-950 shadow-lg shadow-cyan-500/20 hover:bg-cyan-300">
              Request a Machine
            </button>
          )}
          {view !== 'welcome' && accountMenu}
        </div>

        {view !== 'welcome' && (
          <button
            type="button"
            onClick={() => setMenuOpen((o) => !o)}
            className="rounded-lg p-2 text-slate-200 hover:bg-white/5 lg:hidden"
            aria-label={menuOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={menuOpen}
            aria-controls="mobile-menu"
          >
            {menuOpen ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
          </button>
        )}
        {view === 'public' && (
          <button type="button" onClick={onRequest} className="hidden rounded-lg bg-cyan-400 px-3 py-2 text-sm font-semibold text-slate-950 sm:inline-flex md:hidden">
            Request
          </button>
        )}
      </div>

      {menuOpen && (
        <div id="mobile-menu" className="border-t border-white/10 bg-slate-950/95 px-4 pb-5 pt-2 lg:hidden">
          {inPortal && <p className="px-3 pb-2 pt-1 text-xs font-semibold uppercase tracking-wider text-cyan-300">{portalLabel}</p>}
          {view === 'public' && NAV_SECTIONS.map((s) => (
            <a
              key={s.id}
              href={`#${s.id}`}
              onClick={go(s.id)}
              aria-current={activeSection === s.id ? 'location' : undefined}
              className={cx('block rounded-lg px-3 py-2.5 text-base font-medium', activeSection === s.id ? 'bg-white/5 text-white' : 'text-slate-300')}
            >
              {s.label}
            </a>
          ))}
          {inPortal && (
            <button type="button" onClick={close(() => onSection('home'))} className="block w-full rounded-lg px-3 py-2.5 text-left text-base font-medium text-slate-300">
              Back to Website
            </button>
          )}
          <div className="mt-3 grid gap-2 border-t border-white/10 pt-3">
            {view === 'public' && (
              <button type="button" onClick={close(onRequest)} className="rounded-lg bg-cyan-400 px-4 py-3 text-base font-semibold text-slate-950">Request a Machine</button>
            )}
            {!isAuthenticated ? (
              <button type="button" onClick={close(onLogin)} className="rounded-lg border border-white/15 px-4 py-3 text-base font-medium text-white">Client Log In</button>
            ) : (
              <>
                {view !== 'dashboard' && !isAdmin && <button type="button" onClick={close(() => onPortal('dashboard'))} className="rounded-lg border border-white/15 px-4 py-3 text-base font-medium text-white">Client Portal</button>}
                {isAdmin && view !== 'admin' && <button type="button" onClick={close(() => onPortal('admin'))} className="rounded-lg border border-white/15 px-4 py-3 text-base font-medium text-white">Admin Portal</button>}
                <button type="button" onClick={close(onSignOut)} className="rounded-lg px-4 py-3 text-base font-medium text-red-300">Log Out</button>
              </>
            )}
          </div>
        </div>
      )}
    </nav>
  );
}
