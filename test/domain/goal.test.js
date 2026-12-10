import { test } from 'node:test';
import assert from 'node:assert/strict';
import { todayUtc, localDateOf, validateGoalDate, formatGoalDate, isGoalPast } from '../../src/domain/goalDate.js';
import { validateGoalEmail, validateGoal, MAX_EMAIL_LENGTH } from '../../src/domain/goal.js';

const TODAY = '2026-12-10';

test('todayUtc gives the UTC calendar date', () => {
  assert.equal(todayUtc(Date.UTC(2026, 11, 10, 23, 59) / 1000), '2026-12-10');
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

test('validateGoal combines message, date and email', () => {
  assert.deepEqual(validateGoal({ message: ' win ', goalDate: '2026-12-20', email: 'a@b.co' }, TODAY),
    { ok: true, value: { message: 'win', goalDate: '2026-12-20', email: 'a@b.co' } });
  assert.deepEqual(validateGoal({}, TODAY), { ok: true, value: { message: null, goalDate: null, email: null } });
});

test('validateGoal reports the first error', () => {
  assert.match(/** @type {any} */ (validateGoal({ message: 'x'.repeat(201) }, TODAY)).error, /200/);
  assert.match(/** @type {any} */ (validateGoal({ goalDate: '2020-01-01' }, TODAY)).error, /past/);
  assert.match(/** @type {any} */ (validateGoal({ email: 'nope' }, TODAY)).error, /email/);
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
