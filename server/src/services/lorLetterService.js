const fs = require('fs');
const path = require('path');
const { PDFDocument, StandardFonts, rgb } = require('pdf-lib');

// Built-in Letter of Recommendation. The bundled template keeps the NOXIRA
// design (logo, header, signature, stamp, footer) and carries no letter text.
// Every label and the whole letter body is drawn by code, so names, dates and
// pronouns change per student and text extraction shows only the real text.
const TEMPLATE_PATH = path.resolve(__dirname, '../../assets/lor/lor-standard-template.pdf');

const PAGE_H = 841.89;
const LEFT = 80;
const RIGHT = 521;
const FONT_SIZE = 11;
const LINE = 17.2;

function ordinal(n) {
  const v = n % 100;
  if (v >= 11 && v <= 13) return `${n}th`;
  switch (n % 10) {
    case 1: return `${n}st`;
    case 2: return `${n}nd`;
    case 3: return `${n}rd`;
    default: return `${n}th`;
  }
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** 2027-02-01 -> "1st February 2027" (IST calendar day). */
function formatLorDate(value) {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const ist = new Date(d.getTime() + 5.5 * 3600 * 1000);
  return `${ordinal(ist.getUTCDate())} ${MONTHS[ist.getUTCMonth()]} ${ist.getUTCFullYear()}`;
}

/** Ms./Mr. and pronouns from the gender field; neutral when missing or other. */
function pronounsFor(gender) {
  const g = String(gender || '').trim().toLowerCase();
  if (['female', 'f', 'woman', 'girl'].includes(g)) {
    return { honorific: 'Ms.', subject: 'she', Subject: 'She', object: 'her', possessive: 'her', plural: false };
  }
  if (['male', 'm', 'man', 'boy'].includes(g)) {
    return { honorific: 'Mr.', subject: 'he', Subject: 'He', object: 'him', possessive: 'his', plural: false };
  }
  return { honorific: '', subject: 'they', Subject: 'They', object: 'them', possessive: 'their', plural: true };
}

function winAnsiSafe(font, text) {
  const s = String(text == null ? '' : text);
  try {
    font.encodeText(s);
    return s;
  } catch (e) {
    const stripped = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    return stripped.split('').filter((ch) => {
      try { font.encodeText(ch); return true; } catch (e2) { return false; }
    }).join('');
  }
}

function internRole(title) {
  const t = String(title || '').trim();
  if (!t) return 'Intern';
  return /intern\b/i.test(t) ? t : `${t} Intern`;
}

function domainOf(title) {
  return String(title || '').trim().replace(/\s+intern(ship)?$/i, '');
}

/** Builds the paragraph model. Segments: { t, b } (bold). */
function buildParagraphs(d) {
  const p = pronounsFor(d.gender);
  const first = String(d.studentName || '').trim().split(/\s+/)[0] || 'The student';
  const fullRef = `${p.honorific ? `${p.honorific} ` : ''}${d.studentName}`;
  const role = internRole(d.programTitle);
  const domain = domainOf(d.programTitle);
  const verb = (singular, plural) => (p.plural ? plural : singular);
  return [
    { gap: 2.2, segs: [{ t: 'TO WHOM IT MAY CONCERN Letter of Recommendation', b: true }] },
    {
      gap: 10.6,
      justify: true,
      segs: [
        { t: 'This letter is to formally recommend ' },
        { t: `${fullRef},`, b: true },
        { t: ' who worked with ' },
        { t: 'NOXIRA TECHNOLOGIES', b: true },
        { t: ' as a ' },
        { t: role, b: true },
        { t: ' from ' },
        { t: `${formatLorDate(d.startDate)} ${`to ${formatLorDate(d.endDate)}.`.replace(/ /g, '\u00a0')}`, b: true }
      ]
    },
    {
      gap: 12,
      justify: true,
      segs: [{
        t: `During ${p.possessive} internship, ${first} demonstrated a strong interest in the domain and a genuine willingness to learn. ${p.Subject} actively engaged in understanding project requirements, completing assigned tasks on time, and applying the concepts and tools of the domain to real project work. ${p.Subject} also took feedback positively and showed steady improvement throughout the internship.`
      }]
    },
    {
      gap: 8.5,
      segs: [{ t: `Throughout the internship, ${p.subject} gained practical exposure in ` }, { t: `${domain},`, b: true }, { t: ' including:' }]
    },
    {
      gap: 7, bullet: true, justify: true, indent: 26,
      segs: [{ t: 'Technical Skills:', b: true }, { t: ' Hands-on use of the core tools, technologies and concepts of the domain.' }]
    },
    {
      gap: 7, bullet: true, justify: true, indent: 26,
      segs: [{ t: 'Project Work:', b: true }, { t: ' Completing real-world tasks and submitting them within the given deadlines.' }]
    },
    {
      gap: 7, bullet: true, justify: true, indent: 26,
      segs: [{ t: 'Professional Practices:', b: true }, { t: ' Problem-solving, debugging, documentation and presenting work professionally.' }]
    },
    {
      gap: 18,
      justify: true,
      segs: [{
        t: `We appreciate ${p.possessive} participation and contributions during ${p.possessive} internship and wish ${p.object} continued success in ${p.possessive} academic and professional journey.`
      }]
    }
  ];
}

function layoutLines(paragraph, fonts, safe, indent) {
  const words = [];
  for (const seg of paragraph.segs) {
    const font = seg.b ? fonts.bold : fonts.regular;
    for (const w of safe(seg.t).split(/[ \t\r\n]+/).filter(Boolean)) words.push({ w: w.replace(/\u00a0/g, ' '), font });
  }
  const maxW = RIGHT - LEFT - indent - (paragraph.bullet ? 5 : 0);
  const lines = [];
  let cur = [];
  let curW = 0;
  const space = fonts.regular.widthOfTextAtSize(' ', FONT_SIZE);
  for (const word of words) {
    const ww = word.font.widthOfTextAtSize(word.w, FONT_SIZE);
    const add = cur.length ? space + ww : ww;
    if (cur.length && curW + add > maxW) {
      lines.push({ words: cur, width: curW });
      cur = [word];
      curW = ww;
    } else {
      cur.push(word);
      curW += add;
    }
  }
  if (cur.length) lines.push({ words: cur, width: curW });
  return { lines, maxW, space };
}

/**
 * Renders the built-in LOR. data: studentName, gender, programTitle,
 * startDate, endDate, issueDate, certificateNumber, applicationId.
 */
async function renderStandardLor(data) {
  const bytes = await fs.promises.readFile(TEMPLATE_PATH);
  const doc = await PDFDocument.load(bytes);
  const page = doc.getPage(0);
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const fonts = { regular, bold };
  const safe = (s) => winAnsiSafe(regular, s);
  const ink = rgb(0.18, 0.2, 0.24);
  const y = (top) => PAGE_H - top - 8.2; // top of text line -> baseline

  // Header values (labels are part of the template).
  const val = (text, x, top) => page.drawText(safe(text), { x, y: y(top), size: FONT_SIZE, font: regular, color: ink });
  const lab = (text, x, top) => page.drawText(text, { x, y: y(top), size: FONT_SIZE, font: bold, color: ink });
  const after = (label, x) => x + bold.widthOfTextAtSize(label, FONT_SIZE) + 3.5;
  lab('Date:', 80, 194.0);
  lab('Student ID:', 379.8, 194.0);
  lab('Certificate ID:', 80, 211.0);
  val(formatLorDate(data.issueDate), after('Date:', 80), 194.0);
  val(data.applicationId || '', after('Student ID:', 379.8), 194.0);
  val(data.certificateNumber || '', after('Certificate ID:', 80), 211.0);

  let top = 253.0;
  for (const para of buildParagraphs(data)) {
    const indent = para.indent || 0;
    const { lines, maxW, space } = layoutLines(para, fonts, safe, indent);
    lines.forEach((line, idx) => {
      let x = LEFT + indent;
      const last = idx === lines.length - 1;
      const gaps = line.words.length - 1;
      const extra = para.justify && !last && gaps > 0 ? (maxW - line.width) / gaps : 0;
      if (para.bullet && idx === 0) {
        page.drawCircle({ x: LEFT + 12, y: y(top) + 3.4, size: 1.6, color: ink });
      }
      line.words.forEach((word, i) => {
        page.drawText(word.w, { x, y: y(top), size: FONT_SIZE, font: word.font, color: ink });
        x += word.font.widthOfTextAtSize(word.w, FONT_SIZE) + space + extra;
        if (i === gaps) return;
      });
      top += LINE;
    });
    top += para.gap || 0;
  }

  return Buffer.from(await doc.save());
}

module.exports = { renderStandardLor, formatLorDate, pronounsFor, internRole, domainOf, buildParagraphs, TEMPLATE_PATH };
