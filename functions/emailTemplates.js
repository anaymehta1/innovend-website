// InnoVend branded email templates (email-client-safe HTML)
// Escape user-supplied text before putting it into email HTML
function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Branded, email-client-safe HTML wrapper (tables + inline styles)
function brandedEmail({ preheader = '', title = '', bodyHtml = '' }) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${escapeHtml(title)}</title>
</head>
<body style="margin:0;padding:0;background-color:#e2e8f0;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;font-size:1px;line-height:1px;">${escapeHtml(preheader)}&#8203;&#847;&#8203;&#847;&#8203;&#847;&#8203;&#847;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#e2e8f0;">
  <tr>
    <td align="center" style="padding:24px 12px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;width:100%;border-collapse:separate;">
        <tr>
          <td bgcolor="#0f172a" style="background-color:#0f172a;background-image:linear-gradient(135deg,#0f172a 0%,#1e3a8a 100%);border-radius:14px 14px 0 0;padding:24px 28px;">
            <table role="presentation" cellpadding="0" cellspacing="0" border="0">
              <tr>
                <td valign="middle" style="padding-right:14px;">
                  <img src="https://innovend.net/innovend-favicon.png" width="48" height="48" alt="InnoVend" style="display:block;width:48px;height:48px;border:0;border-radius:10px;">
                </td>
                <td valign="middle" style="font-family:Arial,Helvetica,sans-serif;">
                  <div style="font-size:20px;font-weight:bold;color:#ffffff;line-height:1.2;">InnoVend LLC</div>
                  <div style="font-size:13px;color:#22d3ee;line-height:1.4;padding-top:2px;">Innovating Convenience, One Vend at a Time</div>
                </td>
              </tr>
            </table>
          </td>
        </tr>
        <tr>
          <td bgcolor="#ffffff" style="background-color:#ffffff;padding:32px 28px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#0f172a;">
            ${title ? `<h1 style="margin:0 0 16px 0;font-size:22px;line-height:1.3;color:#0f172a;font-family:Arial,Helvetica,sans-serif;">${escapeHtml(title)}</h1>` : ''}
            ${bodyHtml}
          </td>
        </tr>
        <tr>
          <td bgcolor="#f8fafc" style="background-color:#f8fafc;border-radius:0 0 14px 14px;padding:20px 28px;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.6;color:#64748b;border-top:1px solid #e2e8f0;">
            <strong style="color:#334155;">InnoVend LLC</strong> &middot; Montgomery County, Maryland<br>
            <a href="mailto:hello@innovend.net" style="color:#2563eb;text-decoration:none;">hello@innovend.net</a> &middot; <a href="https://innovend.net" style="color:#2563eb;text-decoration:none;">innovend.net</a><br>
            <span style="color:#94a3b8;">InnoVend will never ask for your password or verification code by phone, text or email.</span>
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>
</body>
</html>`;
}

// Big monospace code box used for one-time codes
function codeBox(code) {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 20px 0;">
  <tr>
    <td bgcolor="#eff6ff" style="background-color:#eff6ff;border:2px solid #2563eb;border-radius:12px;padding:16px 28px;font-family:'Courier New',Courier,monospace;font-size:36px;font-weight:bold;letter-spacing:8px;color:#1e3a8a;">${escapeHtml(code)}</td>
  </tr>
</table>`;
}

function formatEasternTime(date = new Date()) {
  return date.toLocaleString('en-US', {
    timeZone: 'America/New_York',
    dateStyle: 'medium',
    timeStyle: 'short'
  }) + ' ET';
}

// Admin 2FA email (exported for previews)
function buildAdmin2FAEmail(code, requestedAt = new Date()) {
  const when = formatEasternTime(requestedAt);
  const subject = `Your InnoVend admin code: ${code}`;
  const html = brandedEmail({
    preheader: `Your admin sign-in code is ${code}. It expires in 10 minutes.`,
    title: 'Admin sign-in code',
    bodyHtml: `
      <p style="margin:0 0 12px 0;">Use this code to finish signing in to the InnoVend admin portal:</p>
      ${codeBox(code)}
      <p style="margin:0 0 6px 0;"><strong>Expires in 10 minutes.</strong></p>
      <p style="margin:0 0 20px 0;color:#475569;font-size:13px;">Requested ${escapeHtml(when)}</p>
      <p style="margin:0;padding:14px 16px;background-color:#fef2f2;border-left:4px solid #dc2626;border-radius:6px;color:#7f1d1d;font-size:14px;">
        Didn't try to sign in? Reply to this email or contact <a href="mailto:hello@innovend.net" style="color:#b91c1c;">hello@innovend.net</a> right away.
      </p>`
  });
  const text = `InnoVend LLC - Admin sign-in code

Your code: ${code}

Expires in 10 minutes. Requested ${when}.

Didn't try to sign in? Reply to this email or contact hello@innovend.net right away.

InnoVend LLC - Montgomery County, Maryland - innovend.net`;
  return { subject, html, text };
}

module.exports = { escapeHtml, brandedEmail, codeBox, formatEasternTime, buildAdmin2FAEmail };
