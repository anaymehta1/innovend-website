// Shared by the admin Outreach and Live chat tabs.
const SITE = 'https://innovend.net';

export const outreachLinks = (t) => ({
  pixel: `${SITE}/o/${t}.gif`,
  interest: `${SITE}/i/${t}`,
  site: `${SITE}/?r=${t}`,
  unsubscribe: `${SITE}/u/${t}`,
});

// Set by the Outreach tab's "Message" button before switching to the Live chat tab.
let pendingChatTarget = null;
export const setPendingChatTarget = (v) => { pendingChatTarget = v; };
export const takePendingChatTarget = () => { const v = pendingChatTarget; pendingChatTarget = null; return v; };

export const visitorLabel = (v) => {
  if (!v) return 'Visitor';
  const person = v.contactName || '';
  const biz = v.business || '';
  if (person && biz) return `${biz} (${person})`;
  return biz || person || (v.visitorEmail ? v.visitorEmail : `Visitor ${String(v.sessionId || '').slice(-4)}`);
};
