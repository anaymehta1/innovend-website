// Outreach email recipients: https://innovend.net/?r={token} tags this browser so the admin
// portal shows "Joe's Dealership is on the website" and the request form is prefilled.
// Server side: functions/outreach.js (outreachAction).
import { httpsCallable } from 'firebase/functions';
import { functions } from './firebase';
import { analyticsDeclined, getSessionId } from './analytics';

const actionFn = httpsCallable(functions, 'outreachAction');
const KEY = 'innovend_outreach_token';
const TOKEN_RE = /^[A-Za-z0-9]{8,16}$/;

export const isOutreachToken = (t) => TOKEN_RE.test(String(t || ''));

/** Read ?r= from the address bar once, remember it, and take it out of the URL (so a copied link is clean). */
export function captureOutreachToken() {
  try {
    const url = new URL(window.location.href);
    const t = url.searchParams.get('r');
    if (isOutreachToken(t)) {
      localStorage.setItem(KEY, t);
      url.searchParams.delete('r');
      window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
    }
  } catch { /* ignore */ }
}

export const getOutreachToken = () => {
  try { const t = localStorage.getItem(KEY); return isOutreachToken(t) ? t : ''; } catch { return ''; }
};
export const setOutreachToken = (t) => { try { if (isOutreachToken(t)) localStorage.setItem(KEY, t); } catch { /* ignore */ } };

export async function outreachAction(action, token, extra = {}) {
  if (!isOutreachToken(token)) return { found: false };
  try {
    const res = await actionFn({ action, token, ...extra });
    return res.data || { found: false };
  } catch (e) {
    console.error('outreach action failed', e);
    return { found: false, error: true };
  }
}

let lookupCache = null;
/** First name, business and email for prefilling forms and greeting the visitor. */
export function lookupOutreach() {
  const token = getOutreachToken();
  if (!token) return Promise.resolve(null);
  if (!lookupCache) lookupCache = outreachAction('lookup', token).then((r) => (r && r.found && !r.unsubscribed ? { ...r, token } : null));
  return lookupCache;
}

// Visit pings: on every page change plus every 60 seconds while the tab is open.
let timer = null;
let last = { page: '/', section: 'Home' };
const ping = () => {
  const token = getOutreachToken();
  if (!token || analyticsDeclined()) return;
  outreachAction('visit', token, { sessionId: getSessionId(), ...last });
};
export function trackOutreachVisit(page, section, isAdminUser = false) {
  if (isAdminUser || !getOutreachToken()) return;
  last = { page: page || '/', section: section || 'Home' };
  ping();
  if (!timer) timer = setInterval(() => { if (document.visibilityState === 'visible') ping(); }, 60000);
}
