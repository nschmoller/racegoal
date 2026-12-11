import { test } from 'node:test';
import assert from 'node:assert/strict';
import { testDb, testConfig, makeAthlete, fixedClock, collectingLogger, NOW } from '../support/factories.js';
import { createAthleteStore } from '../../src/adapters/store/athletes.js';
import { createGoalReminder } from '../../src/services/goalReminder.js';

/** @param {{ fail?: boolean, athlete?: any }} [options] */
function setup({ fail = false, athlete = { goalDate: '2027-01-10', email: 'runner@example.com' } } = {}) {
  const db = testDb(); makeAthlete(db, athlete);
  const athleteStore = createAthleteStore(db); const logger = collectingLogger();
  const sent = /** @type {any[]} */ ([]);
  const mailer = { async send(/** @type {any} */ mail) { if (fail) throw new Error('smtp down'); sent.push(mail); } };
  const reminder = createGoalReminder({ athleteStore, mailer, config: testConfig(), clock: fixedClock(NOW), logger });
  return { reminder, athleteStore, sent, logger, current: () => /** @type {any} */ (athleteStore.get(987654)) };
}

test('emails the athlete about their passed race and marks it sent', async () => {
  const { reminder, sent, current } = setup();
  assert.equal(await reminder.send(current()), true);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, 'runner@example.com');
  assert.match(sent[0].text, /10 Jan 2027/);
  assert.match(sent[0].text, /https:\/\/racegoal\.example\.com\/dashboard/);
  assert.equal(current().goal_reminder_sent_at, NOW);
});

test('a mail failure is logged, not thrown, and leaves the reminder armed', async () => {
  const { reminder, logger, current } = setup({ fail: true });
  assert.equal(await reminder.send(current()), false);
  assert.equal(current().goal_reminder_sent_at, null);
  assert.ok(logger.entries.some((/** @type {any} */ e) => e.event === 'goal-reminder.failed'));
});

test('does nothing without an email address', async () => {
  const { reminder, sent, current } = setup({ athlete: { goalDate: '2027-01-10', email: null } });
  assert.equal(await reminder.send(current()), false);
  assert.equal(sent.length, 0);
});
