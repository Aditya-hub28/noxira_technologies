const env = require('../config/env');
const DeliveryJob = require('../models/DeliveryJob');
const OfferDeliveryJob = require('../models/OfferDeliveryJob');
const Application = require('../models/Application');
const MailSummaryRun = require('../models/MailSummaryRun');
const OfferLetter = require('../models/OfferLetter');
const emailService = require('./emailService');
const storageService = require('./storageService');
const { PDFDocument } = require('pdf-lib');

// Resend: a whole email may be at most 40 MB AFTER Base64 encoding (about 30 MB of raw files).
// Gmail, where the summary lands, refuses incoming mail above 25 MB. So each email carries at most
// 15 MB of PDFs (about 20 MB encoded) and a bigger day is split into several parts.
const MAX_PART_BYTES = 15 * 1024 * 1024;

// Instead of a BCC on every mail (which doubles the Resend quota use), the delivery jobs
// already stored in MongoDB are the sent-mail log. Once a day one summary email lists them.

const SENT_STATES = ['PROVIDER_ACCEPTED', 'DELIVERED'];
const FAILED_STATES = ['FAILED', 'BOUNCED'];
const REPORTED_STATES = [...SENT_STATES, ...FAILED_STATES, 'DELIVERY_UNKNOWN'];

function esc(v) {
  return String(v === null || v === undefined ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function labelFor(status) {
  if (SENT_STATES.includes(status)) return 'Sent';
  if (FAILED_STATES.includes(status)) return 'Failed';
  return 'Unknown (check provider)';
}

function fmtTime(d) {
  return new Date(d).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' }) + ' IST';
}

/**
 * Collects every certificate and offer letter mail attempted in [start, end).
 */
async function collectEntries(start, end) {
  const range = { $gte: start, $lt: end };
  const entries = [];

  const certJobs = await DeliveryJob.find({ lastAttemptAt: range, status: { $in: REPORTED_STATES } })
    .populate('participantId', 'fullName')
    .populate('certificateId', 'certificateNumber programTitle fileStorage')
    .lean();
  for (const j of certJobs) {
    entries.push({
      name: (j.participantId && j.participantId.fullName) || '',
      email: j.recipientEmail,
      type: 'Certificate',
      reference: (j.certificateId && j.certificateId.certificateNumber) || '',
      pdfRef: (j.certificateId && j.certificateId.fileStorage && j.certificateId.fileStorage.diskPath) || '',
      at: j.lastAttemptAt,
      status: j.status,
      error: j.lastError || ''
    });
  }

  const offerJobs = await OfferDeliveryJob.find({ lastAttemptAt: range, status: { $in: REPORTED_STATES } }).lean();
  const apps = await Application.find({ applicationId: { $in: offerJobs.map((j) => j.applicationId) } })
    .populate('participantId', 'fullName')
    .lean();
  const letters = await OfferLetter.find({ _id: { $in: offerJobs.map((j) => j.offerLetterId) } }).select('pdfPath').lean();
  const letterById = new Map(letters.map((l) => [String(l._id), l]));
  const appById = new Map(apps.map((a) => [a.applicationId, a]));
  for (const j of offerJobs) {
    const app = appById.get(j.applicationId);
    entries.push({
      name: (app && app.participantId && app.participantId.fullName) || '',
      email: j.recipientEmail,
      type: 'Offer letter',
      reference: j.applicationId,
      pdfRef: (letterById.get(String(j.offerLetterId)) || {}).pdfPath || '',
      at: j.lastAttemptAt,
      status: j.status,
      error: j.lastError || ''
    });
  }

  entries.sort((a, b) => new Date(a.at) - new Date(b.at));
  return entries;
}

/**
 * Merges the PDFs of sent mails, in send order, into parts of at most MAX_PART_BYTES each.
 * Returns { parts: [{ buffer, count }], skipped: [entry + reason] }.
 */
async function buildMergedPdfParts(entries, maxBytes = MAX_PART_BYTES) {
  const parts = [];
  const skipped = [];
  let doc = null;
  let rawBytes = 0;
  let count = 0;

  const flush = async () => {
    if (doc && count > 0) parts.push({ buffer: Buffer.from(await doc.save()), count });
    doc = null; rawBytes = 0; count = 0;
  };

  for (const e of entries) {
    if (!SENT_STATES.includes(e.status)) continue;
    if (!e.pdfRef) { skipped.push({ ...e, reason: 'no PDF stored' }); continue; }
    let bytes;
    try {
      bytes = await storageService.readStoredFile(e.pdfRef);
    } catch (err) {
      skipped.push({ ...e, reason: 'PDF file not readable' });
      continue;
    }
    if (bytes.length > maxBytes) { skipped.push({ ...e, reason: 'PDF larger than the part size limit' }); continue; }
    if (doc && rawBytes + bytes.length > maxBytes) await flush();
    try {
      const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
      if (!doc) doc = await PDFDocument.create();
      const pages = await doc.copyPages(src, src.getPageIndices());
      pages.forEach((pg) => doc.addPage(pg));
      rawBytes += bytes.length;
      count += 1;
    } catch (err) {
      skipped.push({ ...e, reason: 'not a readable PDF' });
    }
  }
  await flush();
  return { parts, skipped };
}

function toCsv(entries) {
  const cell = (v) => `"${String(v === null || v === undefined ? '' : v).replace(/"/g, '""')}"`;
  const rows = [['Name', 'Email', 'Mail type', 'Reference', 'Time (IST)', 'Result', 'Error']];
  for (const e of entries) rows.push([e.name, e.email, e.type, e.reference, fmtTime(e.at), labelFor(e.status), e.error]);
  return rows.map((r) => r.map(cell).join(',')).join('\n');
}

function buildSummaryMail(entries, start, end) {
  const sent = entries.filter((e) => SENT_STATES.includes(e.status)).length;
  const failed = entries.filter((e) => FAILED_STATES.includes(e.status)).length;
  const unknown = entries.length - sent - failed;
  const subject = `NOXIRA daily mail summary: ${entries.length} mails (${sent} sent, ${failed} failed${unknown ? `, ${unknown} unknown` : ''})`;

  const th = 'style="text-align:left;padding:6px 8px;border-bottom:2px solid #cbd5e1;font-size:12px;"';
  const td = 'style="padding:6px 8px;border-bottom:1px solid #e2e8f0;font-size:12px;"';
  const rows = entries.map((e) => `<tr>
      <td ${td}>${esc(e.name)}</td><td ${td}>${esc(e.email)}</td><td ${td}>${esc(e.type)}</td>
      <td ${td}>${esc(e.reference)}</td><td ${td}>${esc(fmtTime(e.at))}</td>
      <td ${td}>${esc(labelFor(e.status))}${e.error ? `<br/><span style="color:#b91c1c;">${esc(e.error)}</span>` : ''}</td></tr>`).join('');

  const html = `<div style="font-family:Arial,sans-serif;color:#0f172a;">
    <h2 style="margin:0 0 8px 0;">NOXIRA daily mail summary</h2>
    <p style="margin:0 0 12px 0;font-size:13px;">${esc(fmtTime(start))} to ${esc(fmtTime(end))}<br/>
    Total ${entries.length} | Sent ${sent} | Failed ${failed} | Unknown ${unknown}</p>
    <table style="border-collapse:collapse;width:100%;"><thead><tr>
      <th ${th}>Name</th><th ${th}>Email</th><th ${th}>Mail</th><th ${th}>Reference</th><th ${th}>Time</th><th ${th}>Result</th>
    </tr></thead><tbody>${rows}</tbody></table>
    <p style="font-size:11px;color:#64748b;margin-top:12px;">The same list is attached as a CSV, with one merged PDF of all documents sent in this period (in send order). It does not copy the student mails.</p>
  </div>`;

  const text = `NOXIRA daily mail summary\nTotal ${entries.length} | Sent ${sent} | Failed ${failed} | Unknown ${unknown}\n\n` +
    entries.map((e) => `${fmtTime(e.at)} | ${e.type} | ${e.name} <${e.email}> | ${labelFor(e.status)}${e.error ? ` (${e.error})` : ''}`).join('\n');

  return { subject, html, text };
}

/**
 * Sends one summary of everything since the last successful run. Sends nothing when no mail went out.
 */
async function sendDailySummary({ now = new Date(), to = env.MAIL_SUMMARY.TO } = {}) {
  if (!to || !to.trim()) return { skipped: 'disabled' };

  const last = await MailSummaryRun.findOne({ status: { $in: ['SENT', 'EMPTY'] } }).sort({ windowEnd: -1 }).lean();
  const start = last ? last.windowEnd : new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const end = now;

  const entries = await collectEntries(start, end);
  if (entries.length === 0) {
    await MailSummaryRun.create({ windowStart: start, windowEnd: end, entryCount: 0, status: 'EMPTY' });
    return { skipped: 'no-mails', count: 0 };
  }

  const { subject, html, text } = buildSummaryMail(entries, start, end);
  const from = (env.SMTP && env.SMTP.FROM && env.SMTP.FROM.trim())
    ? (env.SMTP.FROM.includes('<') ? env.SMTP.FROM : `"NOXIRA Credentials" <${env.SMTP.FROM}>`)
    : 'NOXIRA Dev Mock <mock@localhost.invalid>';
  const day = end.toISOString().slice(0, 10);

  try {
    const { parts, skipped } = await buildMergedPdfParts(entries);
    const total = Math.max(parts.length, 1);
    const skipNote = skipped.length
      ? `\n\nNot in the merged PDF (${skipped.length}): ` + skipped.map((e) => `${e.name || e.email} (${e.reference}): ${e.reason}`).join('; ')
      : '';
    const transporter = emailService.getTransporter();
    const messageIds = [];

    for (let i = 0; i < total; i++) {
      const attachments = [];
      if (i === 0) attachments.push({ filename: `noxira-mail-summary-${day}.csv`, content: toCsv(entries), contentType: 'text/csv' });
      if (parts[i]) {
        attachments.push({ filename: `noxira-sent-documents-${day}-part-${i + 1}-of-${total}.pdf`, content: parts[i].buffer, contentType: 'application/pdf' });
      }
      const info = await transporter.sendMail(i === 0
        ? {
          from, to: to.trim(),
          subject: total > 1 ? `${subject} [part 1/${total}]` : subject,
          text: text + skipNote,
          html: html + (skipNote ? `<p style="font-size:12px;color:#b91c1c;">${esc(skipNote.trim())}</p>` : ''),
          attachments
        }
        : {
          from, to: to.trim(),
          subject: `NOXIRA daily mail summary, documents part ${i + 1}/${total} (${day})`,
          text: `Merged PDF of sent documents, part ${i + 1} of ${total}, in send order (${parts[i].count} documents). The full list is in part 1.`,
          attachments
        });
      messageIds.push(info.messageId);
    }
    await MailSummaryRun.create({ windowStart: start, windowEnd: end, entryCount: entries.length, status: 'SENT', providerMessageId: messageIds.join(',') });
    return { sent: true, count: entries.length, emails: total, messageIds, skipped: skipped.length };
  } catch (err) {
    // windowEnd of a FAILED row is ignored, so the next run covers this window again.
    await MailSummaryRun.create({ windowStart: start, windowEnd: end, entryCount: entries.length, status: 'FAILED', error: err.message });
    return { sent: false, count: entries.length, error: err.message };
  }
}

function istParts(d) {
  const s = d.toLocaleString('en-CA', { timeZone: 'Asia/Kolkata', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit' });
  const m = s.match(/(\d{4})-(\d{2})-(\d{2}),? (\d{2})/);
  return { day: `${m[1]}-${m[2]}-${m[3]}`, hour: parseInt(m[4], 10) % 24 };
}

/**
 * True when today's summary time (IST hour) has passed and no summary run was recorded since it.
 * Checking "has passed" rather than "is exactly the hour" survives a host that slept through it.
 */
async function isSummaryDue(now = new Date()) {
  const { day, hour } = istParts(now);
  if (hour < env.MAIL_SUMMARY.HOUR_IST) return false;
  const last = await MailSummaryRun.findOne({ status: { $in: ['SENT', 'EMPTY'] } }).sort({ windowEnd: -1 }).lean();
  if (!last) return true;
  return istParts(last.windowEnd).day !== day || istParts(last.windowEnd).hour < env.MAIL_SUMMARY.HOUR_IST;
}

let timer = null;
function startMailSummaryScheduler() {
  if (timer || !env.MAIL_SUMMARY.TO || !env.MAIL_SUMMARY.TO.trim()) return null;
  const tick = async () => {
    try {
      if (await isSummaryDue()) {
        const r = await sendDailySummary();
        console.log('[MAIL SUMMARY]', JSON.stringify(r));
      }
    } catch (err) {
      console.warn('[MAIL SUMMARY] check failed:', err.message);
    }
  };
  timer = setInterval(tick, 15 * 60 * 1000);
  if (timer.unref) timer.unref();
  return timer;
}

module.exports = { collectEntries, buildSummaryMail, buildMergedPdfParts, toCsv, sendDailySummary, isSummaryDue, startMailSummaryScheduler };
