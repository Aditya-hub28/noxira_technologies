const csv = require('csv-parser');
const { Readable } = require('stream');
const Program = require('../models/Program');
const Application = require('../models/Application');
const Submission = require('../models/Submission');
const { generateSubmissionId } = require('../models/Submission');
const ImportBatch = require('../models/ImportBatch');
const AuditLog = require('../models/AuditLog');

/**
 * Module 6: Google Form 2 (final submission) CSV import bridge.
 *
 * The owner creates Google Form 2 himself (project link + UTR/transaction
 * ID). This bridge only imports the exported responses into Submission
 * records. It never creates forms, never generates payment QRs and never
 * treats the student-provided UTR as proof of payment.
 */

// Approved Form 2 layout (owner-confirmed 27 Nov 2026):
//   Page 1: Email (auto-collected by Google), Email I'd (typed), Name
//   (certificate name), Registration No. (= NOX application ID), Domain
//   dropdown, then per Task 1-3 an optional LinkedIn video post link and a
//   GitHub/Drive link (Task 1 repo required, Tasks 2-3 optional).
//   Page 2: UPI QR (form-side, not a column), required UTR and a required
//   payment screenshot file upload (exports as a Drive-link column).
const TARGET_DEFINITIONS = [
  // The student-TYPED email ("Email I'd") is the identity claim used for
  // crosschecks. Google's auto-collected "Email Address" column also exists
  // in the export; it stays available in rawRow but never drives matching.
  { target: 'email', required: true, regex: /^email\s*(i'?d|id)?$/i, fallbackRegex: /email|mail/i },
  { target: 'name', required: false, regex: /^name$|full\s*name|certificate/i },
  { target: 'applicationId', required: false, regex: /application.*id|nox[-\s]?id|reg(istration)?\s*(no\.?|number|id)\b/i },
  { target: 'programme', required: true, regex: /programme|program|domain|internship|track|course/i },
  // Task-specific link targets MUST be evaluated before projectLink so its
  // generic fallback can never steal a LinkedIn or Task 2/3 column.
  { target: 'linkedinTask1', required: false, regex: /linkedin[\s\S]*task\s*1|task\s*1[\s\S]*linkedin/i },
  { target: 'linkedinTask2', required: false, regex: /linkedin[\s\S]*task\s*2|task\s*2[\s\S]*linkedin/i },
  { target: 'linkedinTask3', required: false, regex: /linkedin[\s\S]*task\s*3|task\s*3[\s\S]*linkedin/i },
  { target: 'repoTask2', required: false, regex: /(github|repository|repo|drive)[\s\S]*task\s*2|task\s*2[\s\S]*(github|repository|repo|drive)/i },
  { target: 'repoTask3', required: false, regex: /(github|repository|repo|drive)[\s\S]*task\s*3|task\s*3[\s\S]*(github|repository|repo|drive)/i },
  // Canonical project link = the Task 1 GitHub/Drive column on the approved
  // form (its header matches the task-1 alternative below). Older simple
  // exports with a generic "Project Link" column still map via the rest.
  { target: 'projectLink', required: true, regex: /(github|repository|repo|drive)[\s\S]*task\s*1|task\s*1[\s\S]*(github|repository|repo|drive)|project.*(link|url)|link.*project|github|drive.*link|project\s*submission/i, fallbackRegex: /link|url/i },
  { target: 'transactionId', required: true, regex: /utr|transaction|txn|payment.*(id|ref)|reference.*(id|number)/i },
  { target: 'paymentScreenshot', required: false, regex: /screenshot|payment.*(proof|upload|image|shot)/i },
  { target: 'timestamp', required: false, regex: /timestamp|submission.*time|date/i }
];

function parseCsvBuffer(buffer) {
  return new Promise((resolve, reject) => {
    if (!buffer || buffer.length === 0) {
      return reject(new Error('CSV file is empty'));
    }
    const rawRows = [];
    let detectedHeaders = null;
    let headerError = null;

    const stream = Readable.from(buffer);
    const parser = csv({
      trim: true,
      mapHeaders: ({ header, index }) => (index === 0 ? header.replace(/^﻿/, '') : header).trim()
    });

    parser.on('headers', (headers) => {
      detectedHeaders = headers;
      const seen = new Set();
      const duplicates = [];
      for (const h of headers) {
        if (seen.has(h)) duplicates.push(h);
        else seen.add(h);
      }
      if (duplicates.length > 0) {
        headerError = new Error(`CSV file contains duplicate column header(s): ${duplicates.map((d) => `"${d}"`).join(', ')}. Please rename duplicate columns in the sheet and re-export.`);
      }
    });
    parser.on('data', (row) => { if (!headerError) rawRows.push(row); });
    parser.on('end', () => {
      if (headerError) return reject(headerError);
      if (!detectedHeaders || detectedHeaders.length === 0 || rawRows.length === 0) {
        return reject(new Error('CSV file is empty'));
      }
      resolve({ headers: detectedHeaders, rows: rawRows });
    });
    parser.on('error', reject);
    stream.pipe(parser);
  });
}

function suggestColumnMapping(headers) {
  const assignedHeaders = new Set();
  const suggestions = [];
  for (const def of TARGET_DEFINITIONS) {
    let matchedHeader = null;
    for (const h of headers) {
      if (assignedHeaders.has(h)) continue;
      if (def.regex.test(h)) { matchedHeader = h; break; }
    }
    if (!matchedHeader && def.fallbackRegex) {
      for (const h of headers) {
        if (assignedHeaders.has(h)) continue;
        if (def.fallbackRegex.test(h)) { matchedHeader = h; break; }
      }
    }
    suggestions.push({ target: def.target, header: matchedHeader || '', required: def.required });
    if (matchedHeader) assignedHeaders.add(matchedHeader);
  }
  return suggestions;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const HTTP_URL_RE = /^https?:\/\/\S+$/i;

// Resolve a programme code from a free-text form value (exact code or exact title, case-insensitive)
function resolveProgramCode(rawValue, programs) {
  const val = (rawValue || '').trim();
  if (!val) return { code: '', error: 'Programme is required' };
  const upper = val.toUpperCase();
  const byCode = programs.find((p) => p.code === upper);
  if (byCode) return { code: byCode.code };
  const lower = val.toLowerCase();
  const byTitle = programs.find((p) => (p.title || '').trim().toLowerCase() === lower);
  if (byTitle) return { code: byTitle.code };
  return { code: '', error: `Unknown programme "${val}"` };
}

/**
 * Crosscheck a row against original Application records.
 * Crosschecks: claimed application ID (when provided) + email + programme.
 * Matching by email+programme is an identity CLAIM crosscheck, not proof.
 */
async function crosscheckRow({ email, programCode, claimedApplicationId }) {
  if (claimedApplicationId) {
    const application = await Application.findOne({ applicationId: claimedApplicationId }).populate('participantId');
    if (!application) {
      return { matchState: 'UNMATCHED', application: null, reason: `Application ID ${claimedApplicationId} not found` };
    }
    const appEmail = (application.participantId?.normalizedEmail || application.participantId?.email || '').toLowerCase().trim();
    if (appEmail !== email) {
      return { matchState: 'UNMATCHED', application: null, reason: `Application ID ${claimedApplicationId} belongs to a different email` };
    }
    if (application.programCode !== programCode) {
      return { matchState: 'UNMATCHED', application: null, reason: `Application ID ${claimedApplicationId} is for programme ${application.programCode}, not ${programCode}` };
    }
    return { matchState: 'MATCHED', application, reason: 'Matched by application ID + email + programme' };
  }

  const applications = await Application.find({ programCode }).populate('participantId');
  const emailMatches = applications.filter((a) => {
    const appEmail = (a.participantId?.normalizedEmail || a.participantId?.email || '').toLowerCase().trim();
    return appEmail === email;
  });
  if (emailMatches.length === 0) {
    return { matchState: 'UNMATCHED', application: null, reason: 'No application found for this email + programme combination' };
  }
  // Prefer an approved application, then the most recent
  emailMatches.sort((a, b) => {
    const aScore = (a.status === 'APPROVED' ? 1 : 0);
    const bScore = (b.status === 'APPROVED' ? 1 : 0);
    if (aScore !== bScore) return bScore - aScore;
    return new Date(b.appliedAt || 0) - new Date(a.appliedAt || 0);
  });
  return { matchState: 'MATCHED', application: emailMatches[0], reason: 'Matched by email + programme (identity claim, not proof)' };
}

async function evaluateRows(rows, colMap, programs) {
  const headerFor = (target) => {
    const entry = colMap.find((m) => m.target === target);
    return entry && entry.header ? entry.header : null;
  };
  const hEmail = headerFor('email');
  const hProgramme = headerFor('programme');
  const hProject = headerFor('projectLink');
  const hTxn = headerFor('transactionId');
  const hAppId = headerFor('applicationId');
  const hTimestamp = headerFor('timestamp');
  const hName = headerFor('name');
  const hLinkedin1 = headerFor('linkedinTask1');
  const hLinkedin2 = headerFor('linkedinTask2');
  const hLinkedin3 = headerFor('linkedinTask3');
  const hRepo2 = headerFor('repoTask2');
  const hRepo3 = headerFor('repoTask3');
  const hShot = headerFor('paymentScreenshot');

  // Same UTR appearing under different emails within this file
  const utrEmails = new Map();
  for (const r of rows) {
    const hTxn = colMap.find((m) => m.target === 'transactionId');
    const hEm = colMap.find((m) => m.target === 'email');
    if (!hTxn || !hTxn.header || !hEm || !hEm.header) break;
    const u = (r[hTxn.header] || '').trim();
    const em = (r[hEm.header] || '').trim().toLowerCase();
    if (!u || !em) continue;
    if (!utrEmails.has(u)) utrEmails.set(u, new Set());
    utrEmails.get(u).add(em);
  }

  const evaluated = [];
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const email = (r[hEmail] || '').trim().toLowerCase();
    const programmeRaw = (r[hProgramme] || '').trim();
    const projectLink = (r[hProject] || '').trim();
    const transactionId = (r[hTxn] || '').trim();
    const claimedApplicationId = hAppId ? (r[hAppId] || '').trim().toUpperCase() : '';
    const tsRaw = hTimestamp ? (r[hTimestamp] || '').trim() : '';
    const name = hName ? (r[hName] || '').trim() : '';
    const linkedin1 = hLinkedin1 ? (r[hLinkedin1] || '').trim() : '';
    const linkedin2 = hLinkedin2 ? (r[hLinkedin2] || '').trim() : '';
    const linkedin3 = hLinkedin3 ? (r[hLinkedin3] || '').trim() : '';
    const repo2 = hRepo2 ? (r[hRepo2] || '').trim() : '';
    const repo3 = hRepo3 ? (r[hRepo3] || '').trim() : '';
    // Raw string, never URL-validated: Google's file-upload column can hold
    // several comma-separated Drive links. Untrusted claim, like the UTR.
    const paymentScreenshot = hShot ? (r[hShot] || '').trim() : '';

    const errors = [];
    if (!email || !EMAIL_RE.test(email)) errors.push('Valid email is required');
    const prog = resolveProgramCode(programmeRaw, programs);
    if (prog.error) errors.push(prog.error);
    if (!projectLink || !HTTP_URL_RE.test(projectLink)) errors.push('Task 1 GitHub/Drive link must be an http(s) URL');
    if (!transactionId) errors.push('Transaction ID (UTR) is required');
    // Optional per-task links: validated only when the student provided one
    const optionalLinks = [
      ['LinkedIn post (Task 1)', linkedin1],
      ['GitHub/Drive link (Task 2)', repo2],
      ['LinkedIn post (Task 2)', linkedin2],
      ['LinkedIn post (Task 3)', linkedin3],
      ['GitHub/Drive link (Task 3)', repo3]
    ];
    for (const [label, url] of optionalLinks) {
      if (url && !HTTP_URL_RE.test(url)) errors.push(`${label} must be an http(s) URL`);
    }
    if (claimedApplicationId && !/^NOX-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6}$/.test(claimedApplicationId)) {
      errors.push('Application ID must be in NOX-XXXXXX format');
    }
    let formSubmittedAt = null;
    if (tsRaw) {
      const parsed = new Date(tsRaw);
      if (!isNaN(parsed.getTime())) formSubmittedAt = parsed;
    }

    let duplicate = false;
    let possibleCorrection = false;
    let matchState = null;
    let matchReason = null;
    let applicationDoc = null;
    let utrShared = false;

    if (errors.length === 0) {
      const existing = await Submission.findOne({ email, programCode: prog.code, transactionId });
      if (existing) {
        // Module 8: imports NEVER mutate an existing submission. A re-imported
        // row is always a duplicate; when the existing submission has an open
        // correction window it is only FLAGGED as a possible correction - the
        // admin explicitly accepts a correction in the review UI (user: "re
        // review accept ... admin dekhega"). Works with the same GitHub URL,
        // the normal updated-code resubmission.
        duplicate = true;
        if (existing.reviewStatus === 'CHANGES_REQUESTED') possibleCorrection = true;
      } else {
        // A UTR is a payment reference: the same UTR claimed by a DIFFERENT
        // applicant is suspicious. Flag it for manual review - it is still
        // not proof or disproof of any payment.
        const shared = await Submission.findOne({ transactionId, email: { $ne: email } }).select('email');
        if (shared) utrShared = true;
        const inFile = utrEmails.get(transactionId);
        if (inFile && (inFile.size > 1)) utrShared = true;
        const cc = await crosscheckRow({ email, programCode: prog.code, claimedApplicationId });
        matchState = cc.matchState;
        matchReason = cc.reason;
        applicationDoc = cc.application;
      }
    }

    evaluated.push({
      rowIndex: i,
      email,
      name: name || undefined,
      programCode: prog.code || programmeRaw,
      claimedApplicationId: claimedApplicationId || undefined,
      projectLink,
      taskLinks: {
        task1: { linkedin: linkedin1 || undefined, repo: projectLink || undefined },
        task2: { linkedin: linkedin2 || undefined, repo: repo2 || undefined },
        task3: { linkedin: linkedin3 || undefined, repo: repo3 || undefined }
      },
      paymentScreenshot: paymentScreenshot || undefined,
      transactionId,
      formSubmittedAt,
      duplicate,
      possibleCorrection,
      utrShared,
      errors,
      matchState,
      matchReason,
      matchedApplicationId: applicationDoc ? applicationDoc.applicationId : undefined,
      _applicationDoc: applicationDoc,
      _raw: r
    });
  }
  return evaluated;
}

function stripInternal(ev) {
  return ev.map((e) => {
    const { _applicationDoc, _raw, ...pub } = e;
    return pub;
  });
}

exports.previewForm2 = async (req, res, next) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, message: 'Please upload a CSV file' });
    }
    const { batchId, columnMapping } = req.body;
    const cleanBatch = typeof batchId === 'string' ? batchId.trim().toUpperCase() : '';
    if (!cleanBatch) {
      return res.status(400).json({ success: false, message: 'Batch ID is required. Please specify a non-empty batch ID.' });
    }

    let parsed;
    try {
      parsed = await parseCsvBuffer(req.file.buffer);
    } catch (parseErr) {
      return res.status(400).json({ success: false, message: parseErr.message });
    }
    const { headers, rows: rawRows } = parsed;
    if (rawRows.length > 1000) {
      return res.status(400).json({ success: false, message: 'CSV exceeds limit of 1,000 rows per batch' });
    }

    let parsedColMap = null;
    if (columnMapping) {
      try { parsedColMap = typeof columnMapping === 'string' ? JSON.parse(columnMapping) : columnMapping; } catch (e) { parsedColMap = null; }
    }
    const suggestions = suggestColumnMapping(headers);
    const effectiveColMap = Array.isArray(parsedColMap) && parsedColMap.length > 0 ? parsedColMap : suggestions;

    const hasRequired = ['email', 'programme', 'projectLink', 'transactionId']
      .every((t) => effectiveColMap.some((m) => m.target === t && m.header));
    if (!hasRequired) {
      return res.json({
        success: true,
        stage: 'MAPPING_REQUIRED',
        headers,
        totalRows: rawRows.length,
        suggestions: effectiveColMap
      });
    }

    const programs = await Program.find({}).select('code title').lean();
    const evaluated = await evaluateRows(rawRows, effectiveColMap, programs);

    const validRows = evaluated.filter((e) => e.errors.length === 0 && !e.duplicate);
    const summary = {
      totalRows: evaluated.length,
      validRows: validRows.length,
      matchedRows: validRows.filter((e) => e.matchState === 'MATCHED').length,
      unmatchedRows: validRows.filter((e) => e.matchState === 'UNMATCHED').length,
      duplicateRows: evaluated.filter((e) => e.duplicate).length,
      errorRows: evaluated.filter((e) => e.errors.length > 0).length
    };

    return res.json({
      success: true,
      stage: 'PREVIEW',
      headers,
      columnMapping: effectiveColMap,
      summary,
      rows: stripInternal(evaluated)
    });
  } catch (error) {
    next(error);
  }
};

exports.commitForm2 = async (req, res, next) => {
  try {
    const { rows, batchId, columnMapping, fileName, fileSizeBytes } = req.body;

    if (!rows || !Array.isArray(rows) || rows.length === 0) {
      return res.status(400).json({ success: false, message: 'No rows provided to commit' });
    }
    if (rows.length > 1000) {
      return res.status(400).json({ success: false, message: 'CSV exceeds limit of 1,000 rows per batch' });
    }
    const cleanBatch = typeof batchId === 'string' ? batchId.trim().toUpperCase() : '';
    if (!cleanBatch) {
      return res.status(400).json({ success: false, message: 'Batch ID is required. Please specify a non-empty batch ID.' });
    }

    let confirmedColMap = columnMapping;
    if (typeof confirmedColMap === 'string') {
      try { confirmedColMap = JSON.parse(confirmedColMap); } catch (e) { confirmedColMap = []; }
    }
    if (!Array.isArray(confirmedColMap)) {
      return res.status(400).json({ success: false, message: 'Invalid column mapping format' });
    }
    const hasRequired = ['email', 'programme', 'projectLink', 'transactionId']
      .every((t) => confirmedColMap.some((m) => m.target === t && m.header));
    if (!hasRequired) {
      return res.status(400).json({
        success: false,
        message: 'Required column mappings (Email, Programme, Project link, Transaction ID) must be mapped'
      });
    }

    // Server-side re-validation: never trust client-evaluated preview results
    const programs = await Program.find({}).select('code title').lean();
    const evaluated = await evaluateRows(rows, confirmedColMap, programs);

    const existingBatch = await ImportBatch.findOne({ batchId: cleanBatch, kind: 'FORM2_RESPONSES', status: 'COMMITTED' });
    if (existingBatch) {
      return res.status(409).json({ success: false, message: `Batch ${cleanBatch} has already been committed.` });
    }

    const importBatch = new ImportBatch({
      fileName: fileName || 'form2-responses.csv',
      fileSizeBytes: fileSizeBytes || 0,
      uploadedBy: req.admin._id,
      kind: 'FORM2_RESPONSES',
      batchId: cleanBatch,
      columnMapping: confirmedColMap,
      status: 'PREVIEW'
    });

    let committed = 0;
    let matched = 0;
    let unmatched = 0;
    let duplicates = 0;
    let errorRows = 0;
    let possibleCorrections = 0;

    for (const e of evaluated) {
      if (e.errors.length > 0) { errorRows++; continue; }
      if (e.duplicate) { duplicates++; if (e.possibleCorrection) possibleCorrections++; continue; }
      // (Module 8: duplicate rows never mutate submissions; corrections are admin-accepted via /review/correction.)
      const submission = new Submission({
        submissionId: generateSubmissionId(),
        email: e.email,
        name: e.name || undefined,
        programCode: e.programCode,
        claimedApplicationId: e.claimedApplicationId || undefined,
        applicationId: e._applicationDoc ? e._applicationDoc._id : null,
        matchState: e.matchState,
        utrSharedFlag: e.utrShared || false,
        projectLink: e.projectLink,
        taskLinks: e.taskLinks || undefined,
        paymentScreenshot: e.paymentScreenshot || undefined,
        transactionId: e.transactionId,
        formSubmittedAt: e.formSubmittedAt || undefined,
        importBatchId: importBatch._id,
        rawRow: e._raw
      });
      await submission.save();
      committed++;
      if (e.matchState === 'MATCHED') matched++; else unmatched++;
    }

    importBatch.totalRows = evaluated.length;
    importBatch.validRows = committed;
    importBatch.duplicateRows = duplicates;
    importBatch.possibleCorrectionRows = possibleCorrections;
    importBatch.errorRows = errorRows;
    importBatch.status = 'COMMITTED';
    await importBatch.save();

    await AuditLog.create({
      actorType: 'ADMIN',
      actorId: req.admin._id,
      action: 'FORM2_COMMITTED',
      targetEntity: 'SUBMISSION',
      targetId: importBatch._id,
      summary: `Form 2 batch ${cleanBatch}: ${committed} submissions committed (${matched} matched, ${unmatched} unmatched), ${duplicates} duplicates, ${errorRows} errors`,
      ipAddress: req.ip || '127.0.0.1',
      metadata: {
        batchId: cleanBatch,
        totalRows: evaluated.length,
        committed,
        matched,
        unmatched,
        duplicates,
        errorRows
      }
    });

    return res.status(201).json({
      success: true,
      message: `Committed ${committed} submission(s): ${matched} matched to applications, ${unmatched} unmatched (manual review), ${duplicates} duplicate(s) skipped (${possibleCorrections} possible correction(s) for open review windows - accept them in the review UI), ${errorRows} error row(s) skipped.`,
      summary: { totalRows: evaluated.length, committed, matched, unmatched, duplicates, possibleCorrections, errorRows }
    });
  } catch (error) {
    next(error);
  }
};

// Admin listing of imported submissions (review queues live in later modules)
exports.getSubmissions = async (req, res, next) => {
  try {
    const filter = {};
    if (req.query.matchState === 'MATCHED' || req.query.matchState === 'UNMATCHED') {
      filter.matchState = req.query.matchState;
    }
    // Optional batch scope for the batch-first Payments screen: only
    // submissions matched to applications of this batch.
    if (req.query.batchId) {
      const batchId = req.query.batchId.trim().toUpperCase();
      const batchApps = await Application.find({ batchId }).select('_id').lean();
      filter.applicationId = { $in: batchApps.map((a) => a._id) };
    }
    const submissions = await Submission.find(filter)
      .populate('applicationId', 'applicationId status programTitle batchId')
      .sort({ createdAt: -1 })
      .limit(500)
      .lean();
    res.json({ success: true, count: submissions.length, submissions });
  } catch (error) {
    next(error);
  }
};

/**
 * Module 7: Manual payment verification.
 *
 * The admin checks the bank/UPI app OUTSIDE this system, then explicitly
 * marks the outcome here. This endpoint records that human attestation -
 * it never contacts any payment provider and never treats the UTR as proof.
 *
 * Rules:
 * - VERIFIED requires a MATCHED submission (identity crosscheck resolved).
 * - VERIFIED is terminal: no un-verify in this module.
 * - NOT_FOUND (checked, money not arrived) may later become VERIFIED.
 */
exports.markPayment = async (req, res, next) => {
  try {
    const cleanId = (req.params.submissionId || '').trim().toUpperCase();
    const { state, note } = req.body || {};

    if (!['VERIFIED', 'NOT_FOUND'].includes(state)) {
      return res.status(400).json({ success: false, message: 'State must be VERIFIED or NOT_FOUND.' });
    }
    if (note !== undefined && (typeof note !== 'string' || note.length > 500)) {
      return res.status(400).json({ success: false, message: 'Note must be text up to 500 characters.' });
    }

    const submission = await Submission.findOne({ submissionId: cleanId });
    if (!submission) {
      return res.status(404).json({ success: false, message: `Submission ${cleanId} not found.` });
    }
    if (submission.paymentState === 'VERIFIED') {
      return res.status(409).json({ success: false, message: `Submission ${cleanId} is already marked VERIFIED.` });
    }
    // One payment (UTR) can never be VERIFIED for two different applicants.
    // The same UTR shared across submissions is already review-flagged at import.
    if (state === 'VERIFIED') {
      const otherVerified = await Submission.findOne({
        transactionId: submission.transactionId,
        _id: { $ne: submission._id },
        paymentState: 'VERIFIED'
      }).select('submissionId email');
      if (otherVerified) {
        return res.status(409).json({
          success: false,
          message: `UTR ${submission.transactionId} is already marked VERIFIED for submission ${otherVerified.submissionId} (${otherVerified.email}). One payment cannot be verified for two applicants; resolve manually.`
        });
      }
    }
    if (state === 'VERIFIED' && submission.matchState !== 'MATCHED') {
      return res.status(400).json({
        success: false,
        message: 'Payment can only be marked VERIFIED on submissions matched to an application. Resolve the identity crosscheck first.'
      });
    }

    submission.paymentState = state;
    submission.paymentMarkedBy = req.admin._id;
    submission.paymentMarkedAt = new Date();
    if (note !== undefined && note.trim()) submission.paymentNote = note.trim();
    try {
      await submission.save();
    } catch (saveErr) {
      // DB-level race guard: a concurrent admin action verified this UTR for
      // another submission between our pre-check and this save. The partial
      // unique index on (transactionId where paymentState=VERIFIED) rejected
      // the write - surface the same 409 as the pre-check path.
      if (saveErr && saveErr.code === 11000) {
        const concurrent = await Submission.findOne({
          transactionId: submission.transactionId,
          _id: { $ne: submission._id },
          paymentState: 'VERIFIED'
        }).select('submissionId email');
        return res.status(409).json({
          success: false,
          message: `UTR ${submission.transactionId} is already marked VERIFIED for submission ${concurrent ? concurrent.submissionId : 'another submission'}${concurrent ? ` (${concurrent.email})` : ''}. One payment cannot be verified for two applicants; resolve manually.`
        });
      }
      throw saveErr;
    }

    await AuditLog.create({
      actorType: 'ADMIN',
      actorId: req.admin._id,
      action: 'PAYMENT_MARKED',
      targetEntity: 'SUBMISSION',
      targetId: submission._id,
      summary: `Manual payment attestation for ${submission.submissionId}: marked ${state} by admin on their own bank/UPI app check (the system performs no payment check itself)`,
      ipAddress: req.ip || '127.0.0.1',
      metadata: {
        submissionId: submission.submissionId,
        state,
        claimedTransactionId: submission.transactionId
      }
    });

    return res.json({
      success: true,
      message: state === 'VERIFIED'
        ? `Payment for ${submission.submissionId} marked VERIFIED (manual bank/UPI check recorded).`
        : `Payment for ${submission.submissionId} marked NOT_FOUND (checked, money not received).`,
      submission: {
        submissionId: submission.submissionId,
        paymentState: submission.paymentState,
        paymentMarkedAt: submission.paymentMarkedAt
      }
    });
  } catch (error) {
    next(error);
  }
};


/**
 * Module 8: review workflow. Policy (from the approved plan, no invented rules):
 * - Initial review + 3 free re-reviews: rounds 0..3.
 * - After every CHANGES_REQUESTED the student gets 3 calendar days
 *   (Asia/Kolkata; due at 23:59:59.999 IST on the 3rd day) to correct.
 * - Pass requires the admin to explicitly confirm BOTH requirements complete
 *   AND project properly working.
 * - Feedback after round 3 exhausts the attempts: FAILED_EXHAUSTED means no
 *   certificate eligibility. Nothing here releases or blocks a certificate by
 *   itself (Module 9 gate) and nothing auto-rejects a late correction.
 */

// 3 calendar days in Asia/Kolkata (fixed +05:30, no DST), end of the 3rd day.
function correctionDeadlineIst(fromDate) {
  const IST_MS = (5 * 60 + 30) * 60 * 1000;
  const DAY_MS = 24 * 60 * 60 * 1000;
  const istNow = new Date(fromDate.getTime() + IST_MS);
  const istDayStartUtc = Date.UTC(istNow.getUTCFullYear(), istNow.getUTCMonth(), istNow.getUTCDate());
  const dueIstEndUtc = istDayStartUtc + 4 * DAY_MS - 1; // end of (feedback date + 3 days), IST
  return new Date(dueIstEndUtc - IST_MS);
}

exports.reviewOutcome = async (req, res, next) => {
  try {
    const cleanId = (req.params.submissionId || '').trim().toUpperCase();
    const { action, feedback, requirementsComplete, projectWorking } = req.body || {};

    if (!['CHANGES_REQUESTED', 'PASS'].includes(action)) {
      return res.status(400).json({ success: false, message: 'Action must be CHANGES_REQUESTED or PASS.' });
    }
    if (action === 'CHANGES_REQUESTED' && (typeof feedback !== 'string' || !feedback.trim() || feedback.length > 2000)) {
      return res.status(400).json({ success: false, message: 'Feedback is required (up to 2000 characters) when requesting changes.' });
    }
    if (action === 'PASS' && (requirementsComplete !== true || projectWorking !== true)) {
      return res.status(400).json({
        success: false,
        message: 'Pass requires the admin to explicitly confirm BOTH: requirements complete AND project properly working.'
      });
    }

    const submission = await Submission.findOne({ submissionId: cleanId });
    if (!submission) {
      return res.status(404).json({ success: false, message: `Submission ${cleanId} not found.` });
    }
    if (submission.reviewStatus === 'PASSED' || submission.reviewStatus === 'FAILED_EXHAUSTED') {
      return res.status(409).json({ success: false, message: `Review for ${cleanId} is already ${submission.reviewStatus}; the outcome is terminal.` });
    }
    if (submission.reviewStatus === 'CHANGES_REQUESTED') {
      return res.status(409).json({ success: false, message: `Submission ${cleanId} is awaiting the student's correction; review the resubmitted link when it arrives.` });
    }

    const now = new Date();
    const isFirst = submission.reviewStatus === 'NOT_STARTED';
    const roundNo = submission.currentReviewRound;
    const newStatus = action === 'PASS'
      ? 'PASSED'
      : (roundNo >= 3 ? 'FAILED_EXHAUSTED' : 'CHANGES_REQUESTED');
    const dueAt = (action === 'CHANGES_REQUESTED' && newStatus === 'CHANGES_REQUESTED') ? correctionDeadlineIst(now) : undefined;
    const roundFields = {
      outcome: action === 'PASS' ? 'PASSED' : 'CHANGES_REQUESTED',
      reviewedBy: req.admin._id,
      reviewedAt: now,
      ...(action === 'PASS'
        ? { requirementsComplete: true, projectWorking: true }
        : {
            feedback: feedback.trim(),
            requirementsComplete: requirementsComplete === true,
            projectWorking: projectWorking === true,
            ...(dueAt ? { correctionDueAt: dueAt } : {})
          })
    };

    // Atomic transition guarded by the CURRENT state and round: two concurrent
    // outcomes cannot both apply - the loser's filter matches nothing and it
    // gets a 409, never a double round or a double terminal write.
    let updated;
    if (isFirst) {
      updated = await Submission.findOneAndUpdate(
        { submissionId: cleanId, reviewStatus: 'NOT_STARTED' },
        {
          $push: { reviewRounds: { round: 0, projectLink: submission.projectLink, openedAt: now, ...roundFields } },
          $set: { reviewStatus: newStatus, currentReviewRound: 0 }
        },
        { new: true }
      );
    } else {
      const setPaths = { reviewStatus: newStatus };
      for (const [k, v] of Object.entries(roundFields)) setPaths[`reviewRounds.${roundNo}.${k}`] = v;
      updated = await Submission.findOneAndUpdate(
        { submissionId: cleanId, reviewStatus: 'IN_REVIEW', currentReviewRound: roundNo },
        { $set: setPaths },
        { new: true }
      );
    }
    if (!updated) {
      const current = await Submission.findOne({ submissionId: cleanId }).select('reviewStatus');
      return res.status(409).json({
        success: false,
        message: `Review state changed concurrently (now ${current ? current.reviewStatus : 'unknown'}); refresh and retry.`
      });
    }
    const round = updated.reviewRounds[updated.currentReviewRound];

    await AuditLog.create({
      actorType: 'ADMIN',
      actorId: req.admin._id,
      action: 'REVIEW_OUTCOME',
      targetEntity: 'SUBMISSION',
      targetId: submission._id,
      summary: `Review round ${round.round} for ${updated.submissionId}: ${action}` +
        (action === 'CHANGES_REQUESTED' && updated.reviewStatus === 'CHANGES_REQUESTED'
          ? ` (correction due ${round.correctionDueAt.toISOString()}, 3 calendar days IST)`
          : '') +
        (updated.reviewStatus === 'FAILED_EXHAUSTED' ? ' - attempts exhausted, no certificate eligibility' : ''),
      ipAddress: req.ip || '127.0.0.1',
      metadata: {
        submissionId: updated.submissionId,
        round: round.round,
        action,
        reviewStatus: updated.reviewStatus,
        correctionDueAt: round.correctionDueAt || undefined
      }
    });

    return res.json({
      success: true,
      message: updated.reviewStatus === 'PASSED'
        ? `Review PASSED for ${updated.submissionId} (requirements complete + project properly working, confirmed by admin).`
        : updated.reviewStatus === 'FAILED_EXHAUSTED'
          ? `Feedback recorded for ${updated.submissionId}; all review attempts are exhausted - no certificate eligibility.`
          : `Feedback recorded for ${updated.submissionId}; student has 3 calendar days (until ${round.correctionDueAt.toISOString()}) to correct and resubmit.`,
      review: {
        submissionId: updated.submissionId,
        reviewStatus: updated.reviewStatus,
        currentReviewRound: updated.currentReviewRound,
        rounds: updated.reviewRounds
      }
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Module 8: admin-ACCEPTED correction intake. Imports never mutate a
 * submission; when the student resubmits (same or different link - updating
 * code at the same GitHub URL is the normal case), the admin confirms the
 * correction here and the next review round opens atomically. Late corrections
 * are flagged, never auto-failed.
 */
exports.acceptCorrection = async (req, res, next) => {
  try {
    const cleanId = (req.params.submissionId || '').trim().toUpperCase();
    const { projectLink, formSubmittedAt } = req.body || {};
    if (projectLink !== undefined && (typeof projectLink !== 'string' || !HTTP_URL_RE.test(projectLink.trim()))) {
      return res.status(400).json({ success: false, message: 'Correction link must be an http(s) URL.' });
    }
    let submittedAt = null;
    if (formSubmittedAt !== undefined) {
      submittedAt = new Date(formSubmittedAt);
      if (isNaN(submittedAt.getTime())) {
        return res.status(400).json({ success: false, message: 'formSubmittedAt must be a valid date/time.' });
      }
    }

    const submission = await Submission.findOne({ submissionId: cleanId });
    if (!submission) {
      return res.status(404).json({ success: false, message: `Submission ${cleanId} not found.` });
    }
    if (submission.reviewStatus !== 'CHANGES_REQUESTED') {
      return res.status(409).json({ success: false, message: `Submission ${cleanId} has no open correction window (state: ${submission.reviewStatus}).` });
    }

    const now = new Date();
    const prevRoundNo = submission.currentReviewRound;
    const prevRound = submission.reviewRounds[prevRoundNo];
    const late = Boolean(prevRound && prevRound.correctionDueAt && now > prevRound.correctionDueAt);
    const link = projectLink ? projectLink.trim() : submission.projectLink;

    const updated = await Submission.findOneAndUpdate(
      { submissionId: cleanId, reviewStatus: 'CHANGES_REQUESTED', currentReviewRound: prevRoundNo },
      {
        $push: { reviewRounds: { round: prevRoundNo + 1, projectLink: link, openedAt: now, resubmittedAt: submittedAt || now, resubmittedLate: late } },
        $inc: { currentReviewRound: 1 },
        $set: { reviewStatus: 'IN_REVIEW', projectLink: link }
      },
      { new: true }
    );
    if (!updated) {
      return res.status(409).json({ success: false, message: 'Review state changed concurrently; refresh and retry.' });
    }

    await AuditLog.create({
      actorType: 'ADMIN',
      actorId: req.admin._id,
      action: 'REVIEW_RESUBMISSION',
      targetEntity: 'SUBMISSION',
      targetId: updated._id,
      summary: `Correction accepted by admin for ${updated.submissionId}: review round ${updated.currentReviewRound} opened${late ? ' (late - after the 3 calendar day window; admin decides any extension)' : ''}`,
      ipAddress: req.ip || '127.0.0.1',
      metadata: {
        submissionId: updated.submissionId,
        round: updated.currentReviewRound,
        sameLink: link === submission.projectLink,
        resubmittedLate: late
      }
    });

    return res.json({
      success: true,
      message: `Correction accepted for ${updated.submissionId}; re-review round ${updated.currentReviewRound} is now open${late ? ' (submitted after the 3 calendar day window - flagged LATE)' : ''}.`,
      review: {
        submissionId: updated.submissionId,
        reviewStatus: updated.reviewStatus,
        currentReviewRound: updated.currentReviewRound,
        rounds: updated.reviewRounds
      }
    });
  } catch (error) {
    next(error);
  }
};

exports.correctionDeadlineIst = correctionDeadlineIst;
