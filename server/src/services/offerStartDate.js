// Offer start date: chosen once in Offer Studio (Setting.offerStartDate), applied to every
// offer generated afterwards. End date is always start + 4 weeks. Dates are calendar dates in
// IST, stored at 12:00 IST so they print as the same day in IST and UTC.
const Setting = require('../models/Setting');

const WEEKS = 4;
const COHORT_DAYS = [1, 10, 20];
const IST_OFFSET_MIN = 330;

function pad(n) { return String(n).padStart(2, '0'); }

// { y, m (1-12), d } of the IST calendar day for an instant.
function istDay(instant = new Date()) {
  const t = new Date(new Date(instant).getTime() + IST_OFFSET_MIN * 60000);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
}

function toNoonIst(y, m, d) {
  return new Date(`${y}-${pad(m)}-${pad(d)}T12:00:00+05:30`);
}

function isoDateIst(date) {
  const { y, m, d } = istDay(date);
  return `${y}-${pad(m)}-${pad(d)}`;
}

// Strict YYYY-MM-DD, real calendar date, year 2020-2100. Returns a Date or null.
function parseStartDate(input) {
  if (typeof input !== 'string') return null;
  const mt = /^(\d{4})-(\d{2})-(\d{2})$/.exec(input.trim());
  if (!mt) return null;
  const y = +mt[1], m = +mt[2], d = +mt[3];
  if (y < 2020 || y > 2100 || m < 1 || m > 12 || d < 1) return null;
  const dim = new Date(Date.UTC(y, m, 0)).getUTCDate();
  if (d > dim) return null;
  return toNoonIst(y, m, d);
}

// Nearest upcoming 1st / 10th / 20th (today counts if it is one of them).
function nextCohortStart(now = new Date()) {
  const { y, m, d } = istDay(now);
  for (const day of COHORT_DAYS) {
    if (day >= d) return toNoonIst(y, m, day);
  }
  return m === 12 ? toNoonIst(y + 1, 1, 1) : toNoonIst(y, m + 1, 1);
}

function endFor(startDate) {
  return new Date(new Date(startDate).getTime() + WEEKS * 7 * 24 * 3600 * 1000);
}

// What the next offer will use: the date picked in Offer Studio, else the default.
function resolveOfferDates(selected, now = new Date()) {
  const picked = selected ? new Date(selected) : null;
  const usePicked = picked && !Number.isNaN(picked.getTime());
  const startDate = usePicked ? picked : nextCohortStart(now);
  return { startDate, endDate: endFor(startDate), source: usePicked ? 'selected' : 'default' };
}

async function getOfferStartDateSetting() {
  const s = await Setting.findOne({ key: 'site' }).select('offerStartDate').lean();
  return s && s.offerStartDate ? s.offerStartDate : null;
}

async function resolveOfferDatesFromSettings(now = new Date()) {
  return resolveOfferDates(await getOfferStartDateSetting(), now);
}

module.exports = {
  WEEKS, istDay, isoDateIst, toNoonIst, parseStartDate, nextCohortStart, endFor,
  resolveOfferDates, resolveOfferDatesFromSettings, getOfferStartDateSetting
};
