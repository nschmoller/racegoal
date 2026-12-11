import { test } from 'node:test';
import assert from 'node:assert/strict';
import { todayIn, normalizeTimezone, localDateOf, validateGoalDate, formatGoalDate, isGoalPast, isRaceDayReached } from '../../src/domain/goalDate.js';
import { validateGoalEmail, validateGoal, MAX_EMAIL_LENGTH } from '../../src/domain/goal.js';

const TODAY = '2026-12-10';
// 2026-12-10 23:30 UTC: already 11 Dec in Amsterdam, still 10 Dec in New York.
const NOW = Date.UTC(2026, 11, 10, 23, 30) / 1000;
const EMPTY = { message: null, goalDate: null, email: null, productUpdates: false, creditLine: false, timezone: null };

test('todayIn gives the calendar date in the athlete timezone, UTC without one', () => {
  assert.equal(todayIn(NOW), '2026-12-10');
  assert.equal(todayIn(NOW, 'Europe/Amsterdam'), '2026-12-11');
  assert.equal(todayIn(NOW, 'America/New_York'), '2026-12-10');
});

test('normalizeTimezone keeps real IANA zones and drops anything else', () => {
  assert.equal(normalizeTimezone('Europe/Amsterdam'), 'Europe/Amsterdam');
  for (const raw of [undefined, '', 'Not/AZone', 'x'.repeat(100)]) assert.equal(normalizeTimezone(raw), null);
});

test('localDateOf prefers the local start date over the UTC one', () => {
  assert.equal(localDateOf({ start_date: '2026-12-19T23:30:00Z', start_date_local: '2026-12-20T00:30:00Z' }), '2026-12-20');
  assert.equal(localDateOf({ start_date: '2026-12-19T23:30:00Z' }), '2026-12-19');
});

test('a blank race date means no date', () => {
  for (const raw of [undefined, null, '', '  ']) assert.deepEqual(validateGoalDate(raw, TODAY), { ok: true, value: null });
});

test('today and future dates are accepted', () => {
  assert.deepEqual(validateGoalDate(TODAY, TODAY), { ok: true, value: TODAY });
  assert.deepEqual(validateGoalDate(' 2027-04-21 ', TODAY), { ok: true, value: '2027-04-21' });
});

test('a past race date is rejected', () => {
  assert.deepEqual(validateGoalDate('2026-12-09', TODAY), { ok: false, error: 'Your race date is in the past.' });
});

test('malformed and impossible dates are rejected', () => {
  for (const raw of ['20-12-2026', '2026-02-30', '2026-13-01', 'tomorrow', '2026-1-5']) {
    assert.equal(validateGoalDate(raw, TODAY).ok, false, raw);
  }
});

test('email is optional, trimmed, and checked', () => {
  assert.deepEqual(validateGoalEmail(''), { ok: true, value: null });
  assert.deepEqual(validateGoalEmail(' runner@example.com '), { ok: true, value: 'runner@example.com' });
  assert.equal(validateGoalEmail('not-an-email').ok, false);
  assert.equal(validateGoalEmail(`${'a'.repeat(MAX_EMAIL_LENGTH)}@example.com`).ok, false);
});

test('validateGoal combines the whole form', () => {
  assert.deepEqual(validateGoal({
    message: ' win ', goalDate: '2026-12-20', email: 'a@b.co', productUpdates: 'on', creditLine: 'on', timezone: 'Europe/Amsterdam',
  }, NOW), { ok: true, value: {
    message: 'win', goalDate: '2026-12-20', email: 'a@b.co', productUpdates: true, creditLine: true, timezone: 'Europe/Amsterdam',
  } });
  assert.deepEqual(validateGoal({}, NOW), { ok: true, value: EMPTY });
});

test('validateGoal judges a past race date by the athlete own today', () => {
  assert.equal(validateGoal({ goalDate: '2026-12-10' }, NOW).ok, true, 'still 10 Dec in UTC');
  assert.match(/** @type {any} */ (validateGoal({ goalDate: '2026-12-10', timezone: 'Europe/Amsterdam' }, NOW)).error, /past/);
});

test('validateGoal reports the first error', () => {
  assert.match(/** @type {any} */ (validateGoal({ message: 'x'.repeat(201) }, NOW)).error, /200/);
  assert.match(/** @type {any} */ (validateGoal({ goalDate: '2020-01-01' }, NOW)).error, /past/);
  assert.match(/** @type {any} */ (validateGoal({ email: 'nope' }, NOW)).error, /email/);
});

test('product updates need an email address', () => {
  assert.deepEqual(validateGoal({ productUpdates: 'on' }, NOW), { ok: false, error: 'Add your email address to get product updates.' });
});

test('formatGoalDate is short English day-month-year', () => {
  assert.equal(formatGoalDate('2026-12-20'), '20 Dec 2026');
  assert.equal(formatGoalDate('2027-01-05'), '5 Jan 2027');
});

test('race day itself is not past the goal; the day after is', () => {
  assert.equal(isGoalPast('2026-12-20', '2026-12-20'), false);
  assert.equal(isGoalPast('2026-12-20', '2026-12-21'), true);
  assert.equal(isGoalPast('2026-12-20', '2026-12-19'), false);
  assert.equal(isGoalPast(null, '2030-01-01'), false);
});

test('race day is reached on the day itself and stays reached', () => {
  assert.equal(isRaceDayReached('2026-12-20', '2026-12-19'), false);
  assert.equal(isRaceDayReached('2026-12-20', '2026-12-20'), true);
  assert.equal(isRaceDayReached('2026-12-20', '2026-12-21'), true);
  assert.equal(isRaceDayReached(null, '2030-01-01'), false);
});
