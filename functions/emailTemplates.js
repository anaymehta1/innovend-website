// InnoVend branded email templates (email-client-safe HTML: tables + inline styles,
// with a <style> block for clients that support it: Apple Mail, Gmail, Outlook.com).

const LOGO_URL = 'https://innovend.net/innovend-favicon.png';
const SITE_URL = 'https://innovend.net';

// Same font stack the website uses (system UI: SF Pro on Apple, Segoe UI on Windows, Roboto on Android)
const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Helvetica, Arial, sans-serif";
const MONO = "'SF Mono', SFMono-Regular, Menlo, Consolas, 'Liberation Mono', 'Courier New', monospace";

const C = {
  ink: '#0f172a',      // headings
  text: '#334155',     // body copy
  muted: '#64748b',    // secondary copy
  line: '#e2e8f0',     // dividers
  page: '#f4f7fb',     // page background
  brand: '#209cee',    // logo blue
  brandDark: '#1d6fd6',// buttons / links (AA contrast on white)
  tint: '#eef6fe'      // light brand tint
};

// Escape user-supplied text before putting it into email HTML
function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Primary call-to-action button (bulletproof: works in Outlook too)
function emailButton(url, label) {
  const u = escapeHtml(url);
  const l = escapeHtml(label);
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:28px 0 8px 0;border-collapse:separate;">
  <tr>
    <td align="center" bgcolor="${C.brandDark}" style="border-radius:8px;background-color:${C.brandDark};">
      <!--[if mso]><v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" href="${u}" style="height:46px;v-text-anchor:middle;width:240px;" arcsize="18%" stroke="f" fillcolor="${C.brandDark}"><center style="color:#ffffff;font-family:Segoe UI,Arial,sans-serif;font-size:15px;font-weight:600;">${l}</center></v:roundrect><![endif]-->
      <!--[if !mso]><!-- --><a href="${u}" class="btn" style="display:inline-block;padding:13px 26px;font-family:${FONT};font-size:15px;font-weight:600;line-height:20px;color:#ffffff;text-decoration:none;border-radius:8px;background-color:${C.brandDark};">${l}</a><!--<![endif]-->
    </td>
  </tr>
</table>`;
}

// Branded wrapper. bodyHtml may contain plain <p>, <ul>, <a>, <strong>; they are styled here.
function brandedEmail({ preheader = '', title = '', bodyHtml = '' }) {
  const year = new Date().getFullYear();
  return `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="X-UA-Compatible" content="IE=edge">
<meta name="x-apple-disable-message-reformatting">
<meta name="format-detection" content="telephone=no, date=no, address=no, email=no">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${escapeHtml(title || 'InnoVend')}</title>
<!--[if mso]><style>body,table,td,p,a,h1,li{font-family:'Segoe UI',Arial,sans-serif !important;}</style><![endif]-->
<style>
  body { margin:0 !important; padding:0 !important; width:100% !important; -webkit-text-size-adjust:100%; -ms-text-size-adjust:100%; }
  table { border-collapse:collapse; mso-table-lspace:0; mso-table-rspace:0; }
  img { border:0; outline:none; text-decoration:none; -ms-interpolation-mode:bicubic; }
  .content p { margin:0 0 16px 0; }
  .content ul, .content ol { margin:0 0 16px 0; padding-left:22px; }
  .content li { margin:0 0 6px 0; }
  .content a { color:${C.brandDark}; text-decoration:underline; }
  .content a.btn { color:#ffffff !important; text-decoration:none !important; }
  .content strong, .content b { color:${C.ink}; }
  @media screen and (max-width:620px) {
    .px { padding-left:20px !important; padding-right:20px !important; }
    .h1 { font-size:22px !important; line-height:30px !important; }
    .code { font-size:30px !important; letter-spacing:8px !important; }
    .stack { display:block !important; width:100% !important; text-align:left !important; padding:4px 0 !important; }
  }
  @media (prefers-color-scheme: dark) {
    .bg-page { background-color:#0b1220 !important; }
    .bg-card { background-color:#111a2e !important; }
    .bg-soft { background-color:#16213a !important; }
    .bd { border-color:#24314f !important; }
    .t-ink, .content strong, .content b { color:#f1f5f9 !important; }
    .t-text, .content { color:#cbd5e1 !important; }
    .t-muted { color:#94a3b8 !important; }
    .content a:not(.btn) { color:#60b6f5 !important; }
    .notice { border-top-color:#24314f !important; border-right-color:#24314f !important; border-bottom-color:#24314f !important; }
  }
</style>
</head>
<body class="bg-page" style="margin:0;padding:0;width:100%;background-color:${C.page};">
<div style="display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;mso-hide:all;font-size:1px;line-height:1px;color:${C.page};">${escapeHtml(preheader)}&#8203;&#847;&#8203;&#847;&#8203;&#847;&#8203;&#847;&#8203;&#847;&#8203;&#847;&#8203;&#847;&#8203;&#847;</div>

<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="bg-page" bgcolor="${C.page}" style="width:100%;background-color:${C.page};">
  <!-- Brand bar -->
  <tr>
    <td height="4" bgcolor="${C.brand}" style="height:4px;line-height:4px;font-size:4px;background-color:${C.brand};background-image:linear-gradient(90deg,${C.brand} 0%,${C.brandDark} 100%);">&nbsp;</td>
  </tr>
  <!-- Header -->
  <tr>
    <td align="center" class="bg-card bd" bgcolor="#ffffff" style="background-color:#ffffff;border-bottom:1px solid ${C.line};">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:640px;">
        <tr>
          <td class="px" style="padding:20px 32px;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
              <tr>
                <td class="stack" valign="middle" style="width:50%;">
                  <a href="${SITE_URL}" style="text-decoration:none;">
                    <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
                      <td valign="middle" style="padding-right:12px;"><img src="${LOGO_URL}" width="40" height="40" alt="InnoVend" style="display:block;width:40px;height:40px;border-radius:9px;"></td>
                      <td valign="middle" class="t-ink" style="font-family:${FONT};font-size:18px;font-weight:700;letter-spacing:-0.2px;color:${C.ink};">InnoVend</td>
                    </tr></table>
                  </a>
                </td>
                <td class="stack t-muted" valign="middle" align="right" style="width:50%;font-family:${FONT};font-size:13px;line-height:18px;color:${C.muted};">Innovating convenience,<br>one vend at a time</td>
              </tr>
            </table>
          </td>
        </tr>
      </table>
    </td>
  </tr>
  <!-- Body -->
  <tr>
    <td align="center" class="bg-card" bgcolor="#ffffff" style="background-color:#ffffff;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:640px;">
        <tr>
          <td class="px content t-text" style="padding:40px 32px 36px 32px;font-family:${FONT};font-size:16px;line-height:26px;color:${C.text};">
            ${title ? `<h1 class="h1 t-ink" style="margin:0 0 20px 0;font-family:${FONT};font-size:26px;line-height:34px;font-weight:700;letter-spacing:-0.3px;color:${C.ink};">${escapeHtml(title)}</h1>` : ''}
            ${bodyHtml}
          </td>
        </tr>
      </table>
    </td>
  </tr>
  <!-- Footer -->
  <tr>
    <td align="center" class="bg-page bd" bgcolor="${C.page}" style="background-color:${C.page};border-top:1px solid ${C.line};">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:640px;">
        <tr>
          <td class="px t-muted" style="padding:28px 32px 36px 32px;font-family:${FONT};font-size:13px;line-height:20px;color:${C.muted};">
            <p class="t-ink" style="margin:0 0 4px 0;font-weight:600;color:${C.text};">InnoVend LLC</p>
            <p style="margin:0 0 12px 0;">Free vending machine placement for businesses in Montgomery County, Maryland.</p>
            <p style="margin:0 0 16px 0;"><a href="mailto:hello@innovend.net" style="color:${C.brandDark};text-decoration:none;">hello@innovend.net</a>&nbsp;&nbsp;&middot;&nbsp;&nbsp;<a href="${SITE_URL}" style="color:${C.brandDark};text-decoration:none;">innovend.net</a></p>
            <p style="margin:0;font-size:12px;line-height:18px;color:#94a3b8;">InnoVend will never ask for your password or verification code by phone, text or email.<br>&copy; ${year} InnoVend LLC</p>
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>
</body>
</html>`;
}

// One-time code panel
function codeBox(code, label = 'Your verification code') {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 24px 0;border-collapse:separate;">
  <tr>
    <td align="center" class="bg-soft bd" bgcolor="${C.tint}" style="background-color:${C.tint};border:1px solid #cfe6fb;border-radius:12px;padding:22px 16px;">
      <div class="t-muted" style="font-family:${FONT};font-size:12px;line-height:16px;font-weight:600;letter-spacing:1.2px;text-transform:uppercase;color:${C.muted};padding-bottom:8px;">${escapeHtml(label)}</div>
      <div class="code t-ink" style="font-family:${MONO};font-size:36px;line-height:44px;font-weight:700;letter-spacing:12px;padding-left:12px;color:${C.ink};">${escapeHtml(code)}</div>
    </td>
  </tr>
</table>`;
}

// Subtle notice (security / info)
function noticeBox(html) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:24px 0 0 0;border-collapse:separate;">
  <tr>
    <td class="bg-soft t-text notice" bgcolor="#f8fafc" style="background-color:#f8fafc;border:1px solid ${C.line};border-left:3px solid #f59e0b;border-radius:8px;padding:14px 16px;font-family:${FONT};font-size:14px;line-height:22px;color:${C.text};">${html}</td>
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

// Admin 2FA email
function buildAdmin2FAEmail(code, requestedAt = new Date()) {
  const when = formatEasternTime(requestedAt);
  const subject = `Your InnoVend admin code: ${code}`;
  const html = brandedEmail({
    preheader: `Your admin sign-in code is ${code}. It expires in 10 minutes.`,
    title: 'Your admin sign-in code',
    bodyHtml: `
      <p>Enter this code in the InnoVend admin portal to finish signing in.</p>
      ${codeBox(code)}
      <p style="margin:0 0 4px 0;">This code expires in <strong>10 minutes</strong> and can only be used once.</p>
      <p class="t-muted" style="margin:0;font-size:14px;color:${C.muted};">Requested ${escapeHtml(when)}</p>
      ${noticeBox(`<strong>Didn't try to sign in?</strong> Someone may have your password. Reply to this email or contact <a href="mailto:hello@innovend.net">hello@innovend.net</a> right away.`)}`
  });
  const text = `InnoVend - Your admin sign-in code

${code}

Enter this code in the InnoVend admin portal to finish signing in.
It expires in 10 minutes and can only be used once. Requested ${when}.

Didn't try to sign in? Someone may have your password. Reply to this email or contact hello@innovend.net right away.

InnoVend LLC - Montgomery County, Maryland - innovend.net`;
  return { subject, html, text };
}

module.exports = { escapeHtml, brandedEmail, codeBox, noticeBox, emailButton, formatEasternTime, buildAdmin2FAEmail, EMAIL_FONT: FONT };
