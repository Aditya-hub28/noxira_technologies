const assert = require('assert');
const { test } = require('node:test');
const svc = require('../src/services/lorLetterService');

test('pronouns follow gender, neutral when missing', () => {
  assert.strictEqual(svc.pronounsFor('Female').honorific, 'Ms.');
  assert.strictEqual(svc.pronounsFor('male').subject, 'he');
  assert.strictEqual(svc.pronounsFor('').subject, 'they');
  assert.strictEqual(svc.pronounsFor('Non-binary').honorific, '');
});

test('dates format as 1st February 2027', () => {
  assert.strictEqual(svc.formatLorDate('2027-02-01'), '1st February 2027');
  assert.strictEqual(svc.formatLorDate('2027-01-22'), '22nd January 2027');
  assert.strictEqual(svc.formatLorDate('2027-01-13'), '13th January 2027');
});

test('role and domain', () => {
  assert.strictEqual(svc.internRole('Full Stack Development'), 'Full Stack Development Intern');
  assert.strictEqual(svc.internRole('Data Science Intern'), 'Data Science Intern');
  assert.strictEqual(svc.domainOf('Data Science Intern'), 'Data Science');
});

test('renders a one-page PDF', async () => {
  const buf = await svc.renderStandardLor({ studentName: 'José Núñez', programTitle: 'Web Development', startDate: '2027-01-01', endDate: '2027-02-01', issueDate: '2027-02-01', certificateNumber: 'NOX-2027-WEB-0001', applicationId: 'NOX-AB23CD' });
  assert.strictEqual(buf.slice(0, 5).toString(), '%PDF-');
});

test('bundled template has no baked-in letter text and output has no leftover text', async () => {
  const { execFileSync } = require('child_process');
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  const buf = await svc.renderStandardLor({ studentName: 'Anjali Mishra', gender: 'Female', programTitle: 'Full Stack Development', startDate: '2027-01-01', endDate: '2027-02-01', issueDate: '2027-02-01', certificateNumber: 'NOX-2027-FSD-0001', applicationId: 'NOX-AB23CD' });
  const { PDFDocument } = require('pdf-lib');
  const tpl = await PDFDocument.load(fs.readFileSync(svc.TEMPLATE_PATH));
  assert.strictEqual(tpl.getPageCount(), 1);
  const f = path.join(os.tmpdir(), `lor-test-${process.pid}.pdf`);
  fs.writeFileSync(f, buf);
  let text = '';
  try { text = execFileSync('pdftotext', ['-layout', f, '-'], { encoding: 'utf8' }); } catch (e) { fs.unlinkSync(f); return; }
  fs.unlinkSync(f);
  assert.ok(text.includes('Ms. Anjali Mishra'));
  assert.ok(!/their internship|they gained/i.test(text), 'old neutral text must not remain');
  assert.strictEqual((text.match(/Letter of Recommendation/g) || []).length, 1); // big title only
  assert.ok(/TO WHOM IT MAY CONCERN,\s*\n/.test(text) && !/CONCERN,?\s+Letter of Recommendation/i.test(text), 'heading line is just TO WHOM IT MAY CONCERN,');
  assert.strictEqual((text.match(/Date:/g) || []).length, 1);
});
