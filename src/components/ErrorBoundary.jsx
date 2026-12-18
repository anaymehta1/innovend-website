// Keeps one failed part of the page from blanking the whole site. Most common cause: a pop-up's
// code could not download (weak signal, or the site was updated while the page was open).
import React from 'react';

export default class ErrorBoundary extends React.Component {
  constructor(props) { super(props); this.state = { failed: false }; }

  static getDerivedStateFromError() { return { failed: true }; }

  componentDidCatch(error) { console.error('Part of the page failed to load:', error); }

  render() {
    if (!this.state.failed) return this.props.children;
    if (this.props.silent) return null;
    return (
      <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/90 p-4 text-white" role="alert" data-testid="load-error">
        <div className="w-full max-w-md rounded-2xl border border-white/10 bg-slate-900 p-8 text-center shadow-2xl">
          <h2 className="text-xl font-bold">This part of the page did not load</h2>
          <p className="mt-3 text-slate-300">Please check your connection and refresh. If it keeps happening, email hello@innovend.net.</p>
          <button type="button" onClick={() => window.location.reload()} className="mt-6 w-full rounded-lg bg-cyan-400 py-3 font-semibold text-slate-950 hover:bg-cyan-300">Refresh the page</button>
        </div>
      </div>
    );
  }
}
