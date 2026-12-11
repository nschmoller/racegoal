import { test } from 'node:test';
import assert from 'node:assert/strict';
import { testDb, makeAthlete, fixedClock, collectingLogger, NOW } from '../support/factories.js';
import { createAthleteStore } from '../../src/adapters/store/athletes.js';
import { createAthleteService } from '../../src/services/athleteService.js';
import { MAX_MESSAGE_LENGTH } from '../../src/domain/message.js';

function setup() {
  const db = testDb(); makeAthlete(db);
  const athleteStore = createAthleteStore(db); const logger = collectingLogger();
  const service = createAthleteService({ athleteStore, clock: fixedClock(NOW), logger });
  return { athleteStore, service, logger };
}

test('updates a valid message, reverts blank text to default, and rejects an overlong message', () => {
  const { athleteStore, service } = setup();
  assert.deepEqual(service.updateGoal(987654, { message: 'Mine' }), { ok: true });
  assert.equal(athleteStore.get(987654)?.message, 'Mine');
  assert.deepEqual(service.updateGoal(987654, { message: '  ' }), { ok: true });
  assert.equal(athleteStore.get(987654)?.message, null);
  const result = service.updateGoal(987654, { message: 'x'.repeat(MAX_MESSAGE_LENGTH + 1) });
  assert.ok(!result.ok);
  assert.match(result.error ?? '', /maximum is 200/);
});

test('saves race date and email together and re-arms the reminder', () => {
  const { athleteStore, service } = setup();
  athleteStore.markReminderSent(987654, NOW);
  // NOW is 2027-01-15 UTC.
  assert.deepEqual(service.updateGoal(987654, { message: 'win', goalDate: '2027-04-21', email: 'a@b.co' }), { ok: true });
  const athlete = /** @type {any} */ (athleteStore.get(987654));
  assert.equal(athlete.goal_date, '2027-04-21');
  assert.equal(athlete.email, 'a@b.co');
  assert.equal(athlete.goal_reminder_sent_at, null);
});

test('rejects a race date before today without saving anything', () => {
  const { athleteStore, service } = setup();
  const result = service.updateGoal(987654, { message: 'win', goalDate: '2027-01-14' });
  assert.deepEqual(result, { ok: false, error: 'Your race date is in the past.' });
  assert.equal(athleteStore.get(987654)?.message, null);
});
