const path = require('path');

const LOGO_LIGHT_CID = 'noxira-logo-light@noxira';
const LOGO_DARK_CID = 'noxira-logo-dark@noxira';
const ASSETS = path.join(__dirname, '..', 'assets');
const LOGO_LIGHT_PATH = path.join(ASSETS, 'noxira-logo-light.png');
const LOGO_DARK_PATH = path.join(ASSETS, 'noxira-logo-dark.png');

function esc(v) {
  return String(v === null || v === undefined ? '' : v)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/**
 * Inline (CID) attachments for the two original NOXIRA logo variants (PNG exports of the
 * original on-white / reversed-on-dark logos, each with its own opaque background so the logo stays readable even when a client force-darkens the email; Gmail and Outlook do not render SVG).
 */
function getLogoAttachments() {
  return [
    { filename: 'noxira-logo-light.png', path: LOGO_LIGHT_PATH, cid: LOGO_LIGHT_CID, contentDisposition: 'inline', contentType: 'image/png' },
    { filename: 'noxira-logo-dark.png', path: LOGO_DARK_PATH, cid: LOGO_DARK_CID, contentDisposition: 'inline', contentType: 'image/png' }
  ];
}

// Flat colours only, no gradients. Light is the default; dark applies via prefers-color-scheme
// (and the [data-ogsc] hook some Outlook clients use).
const STYLE = `
  :root { color-scheme: light dark; supported-color-schemes: light dark; }
  .nx-logo-dark { display: none; max-height: 0; overflow: hidden; }
  @media (prefers-color-scheme: dark) {
    .nx-body { background-color: #0b1220 !important; }
    .nx-card { background-color: #111a2e !important; border-color: #24314f !important; }
    .nx-head { background-color: #0a1020 !important; background-image: linear-gradient(#0a1020, #0a1020) !important; }
    .nx-text { color: #e2e8f0 !important; }
    .nx-muted { color: #94a3b8 !important; }
    .nx-box { background-color: #17223a !important; border-color: #24314f !important; }
    .nx-callout { border-left-color: #22d3ee !important; }
    .nx-rule { border-color: #24314f !important; }
    .nx-btn { background-color: #22d3ee !important; color: #0b1220 !important; }
    .nx-link { color: #22d3ee !important; }
    .nx-btn-alt { border-color: #22d3ee !important; color: #22d3ee !important; }
    .nx-accent { background-color: #22d3ee !important; }
    .nx-footer { background-color: #0e1627 !important; }
    .nx-logo-light { display: none !important; }
    .nx-logo-dark { display: block !important; max-height: none !important; margin: 0 auto !important; }
  }
`;

/** Label/value details card. rows = [[label, value], ...]; empty values are skipped. */
function detailsCard(title, rows) {
  const body = rows
    .filter(([, v]) => v !== null && v !== undefined && String(v).trim() !== '')
    .map(([k, v]) => `
        <tr>
          <td class="nx-muted" style="padding: 6px 12px 6px 0; font-size: 13px; color: #64748b; white-space: nowrap; vertical-align: top;">${esc(k)}</td>
          <td class="nx-text" style="padding: 6px 0; font-size: 14px; color: #0f172a; font-weight: bold;">${esc(v)}</td>
        </tr>`).join('');
  return `
    <div class="nx-box" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 14px 18px; margin: 20px 0;">
      <p class="nx-muted" style="margin: 0 0 6px 0; font-size: 12px; letter-spacing: 1px; text-transform: uppercase; color: #64748b;">${esc(title)}</p>
      <table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse: collapse;">${body}</table>
    </div>`;
}

/** Numbered next-steps list. steps = [string (plain text), ...] */
function nextSteps(steps) {
  const items = steps.map((s) => `<li style="margin: 0 0 6px 0;">${s}</li>`).join('');
  return `
    <p class="nx-text" style="margin: 20px 0 6px 0; font-weight: bold; color: #0f172a;">Next steps</p>
    <ol class="nx-text" style="margin: 0; padding-left: 20px; font-size: 14px; color: #1e293b;">${items}</ol>`;
}

function button(url, label) {
  return `<p style="text-align: center; margin: 26px 0;"><a class="nx-btn" href="${url}" style="background-color: #0f172a; color: #ffffff; padding: 12px 24px; text-decoration: none; border-radius: 6px; font-weight: bold; display: inline-block;">${esc(label)}</a></p>`;
}

/** Grid of small info cards, two per row. cards = [[label, value], ...]; empty values skipped. */
function infoCards(cards) {
  const list = cards.filter(([, v]) => v !== null && v !== undefined && String(v).trim() !== '');
  let rows = '';
  for (let i = 0; i < list.length; i += 2) {
    const cell = (c) => c
      ? `<td class="nx-box" width="48%" valign="top" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px 14px;">
            <div class="nx-muted" style="font-size: 11px; letter-spacing: 1px; text-transform: uppercase; color: #64748b;">${esc(c[0])}</div>
            <div class="nx-text" style="font-size: 15px; font-weight: bold; color: #0f172a; margin-top: 2px;">${esc(c[1])}</div>
          </td>`
      : '<td width="48%"></td>';
    rows += `<tr>${cell(list[i])}<td width="4%" style="font-size: 0;">&nbsp;</td>${cell(list[i + 1])}</tr><tr><td colspan="3" height="10" style="font-size: 0; line-height: 10px;">&nbsp;</td></tr>`;
  }
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse: separate; margin: 18px 0 8px 0;">${rows}</table>`;
}

/** Highlighted WhatsApp group section with its button. Returns '' when no link. */
function whatsappSection(url) {
  if (!url) return '';
  return `
    <div class="nx-box nx-callout" style="background-color: #f0f9ff; border: 1px solid #bae6fd; border-left: 4px solid #0ea5e9; border-radius: 8px; padding: 16px 18px; margin: 22px 0;">
      <p class="nx-text" style="margin: 0 0 4px 0; font-weight: bold; font-size: 15px; color: #0f172a;">Join the NOXIRA WhatsApp group</p>
      <p class="nx-muted" style="margin: 0 0 12px 0; font-size: 13px; color: #475569;">Programme tasks, updates and announcements are shared in the group. Join it as soon as you accept this offer.</p>
      <a class="nx-btn" href="${esc(url)}" style="background-color: #0f172a; color: #ffffff; padding: 10px 20px; text-decoration: none; border-radius: 6px; font-weight: bold; display: inline-block;">Join WhatsApp group</a>
    </div>`;
}

/** Bulleted tips section. */
function tipsList(title, tips) {
  const items = tips.map((t) => `<li style="margin: 0 0 6px 0;">${esc(t)}</li>`).join('');
  return `
    <p class="nx-text" style="margin: 22px 0 6px 0; font-weight: bold; color: #0f172a;">${esc(title)}</p>
    <ul class="nx-text" style="margin: 0; padding-left: 20px; font-size: 14px; color: #1e293b;">${items}</ul>`;
}

/** Closing signature block. */
function signature() {
  return `
    <hr class="nx-rule" style="border: 0; border-top: 1px solid #e2e8f0; margin: 26px 0 16px 0;" />
    <p class="nx-text" style="margin: 0; font-size: 14px;">Best regards,<br /><strong>Aditya Jha</strong><br /><span class="nx-muted" style="color: #64748b;">Founder &amp; CEO, NOXIRA TECHNOLOGIES</span></p>`;
}

/** Secondary (outlined) button for the admin-set WhatsApp group link. */
function whatsappButton(url, label) {
  return `<p style="text-align: center; margin: -10px 0 26px 0;"><a class="nx-link nx-btn-alt" href="${esc(url)}" style="color: #0369a1; border: 2px solid #0369a1; padding: 10px 22px; text-decoration: none; border-radius: 6px; font-weight: bold; display: inline-block;">${esc(label)}</a></p>`;
}

/** Wraps body HTML in the shared NOXIRA themed header (logo swaps with theme) and footer. */
function wrapEmailHtml(bodyHtml, subtitle) {
  // Subtitle intentionally not placed in the header: Gmail dark mode recolours header text,
  // which made it unreadable on the always-white header band.
  const sub = '';
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="color-scheme" content="light dark" />
  <meta name="supported-color-schemes" content="light dark" />
  <style>${STYLE}</style>
</head>
<body class="nx-body" style="margin: 0; padding: 16px; background-color: #f1f5f9;">
  <div class="nx-text" style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; color: #1e293b; line-height: 1.6;">
    <div class="nx-card" style="background-color: #ffffff; border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden;">
      <div class="nx-head" style="background-color: #ffffff; background-image: linear-gradient(#ffffff, #ffffff); padding: 24px 24px 18px 24px; text-align: center;">
        <img class="nx-logo-light" src="cid:${LOGO_LIGHT_CID}" alt="NOXIRA Technologies" width="300" style="display: block; margin: 0 auto; width: 300px; max-width: 100%; height: auto; border: 0;" />
        <img class="nx-logo-dark" src="cid:${LOGO_DARK_CID}" alt="" width="300" style="width: 300px; max-width: 100%; height: auto; border: 0;" />
        ${sub}
      </div>
      <div class="nx-accent" style="height: 3px; background-color: #0ea5e9; font-size: 0; line-height: 0;">&nbsp;</div>
      <div style="padding: 24px;">
        ${bodyHtml}
      </div>
      <div class="nx-footer nx-muted" style="padding: 14px 24px; background-color: #f8fafc; text-align: center; font-size: 12px; color: #64748b;">
        NOXIRA TECHNOLOGIES &middot; Palghar, Maharashtra, India<br />
        Questions? <a class="nx-link" href="mailto:internship@getnoxira.tech" style="color: #0369a1;">internship@getnoxira.tech</a>
      </div>
    </div>
  </div>
</body>
</html>`;
}

module.exports = { LOGO_LIGHT_CID, LOGO_DARK_CID, getLogoAttachments, wrapEmailHtml, detailsCard, nextSteps, button, whatsappButton, infoCards, whatsappSection, tipsList, signature };
