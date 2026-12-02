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
