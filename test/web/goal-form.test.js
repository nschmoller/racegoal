// @ts-nocheck
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { testDb, testConfig, makeAthlete, fixedClock, collectingLogger, NOW } from '../support/factories.js';
import { createAthleteStore } from '../../src/adapters/store/athletes.js';
import { createActivityStore } from '../../src/adapters/store/activities.js';
import { createInviteStore } from '../../src/adapters/store/invites.js';
import { createAuthStateStore } from '../../src/adapters/store/authStates.js';
import { createSessions } from '../../src/web/session.js';
import { createAthleteService } from '../../src/services/athleteService.js';
import { createApp } from '../../src/web/app.js';
import { request, form } from '../support/app.js';

// NOW is 2027-01-15 UTC.
function setup() {
  const db = testDb(); const config = testConfig(); const clock = fixedClock(NOW); const logger = collectingLogger();
  const athleteStore = createAthleteStore(db); const invites = createInviteStore(db); const authStates = createAuthStateStore(db);
  const sessions = createSessions(config.sessionSecret);
  const app = createApp({
    config, athleteStore, activityStore: createActivityStore(db), inviteStore: invites, authStateStore: authStates,
    dispatcher: { dispatch() {}, drain: async () => {} }, sessions,
    connectService: { async completeConnect() { return { athleteId: 987654, isNew: true }; } },
    athleteService: createAthleteService({ athleteStore, clock, logger }),
    dataDeletionService: { async deleteAthleteData() {} }, clock, logger,
  });
  const cookie = `${sessions.COOKIE_NAME}=${encodeURIComponent(sessions.sign(987654, NOW + 60))}`;
  const csrf = sessions.csrfToken(sessions.sign(987654, NOW + 60));
  return { db, app, athleteStore, invites, authStates, cookie, csrf };
}

test('the connect page offers optional race date and email fields and carries them through OAuth', async () => {
  const { app, invites, authStates } = setup();
  invites.create({ token: 'valid', now: NOW, expiresAt: NOW + 60 });
  const page = await (await request(app, '/connect?invite=valid')).text();
  assert.match(page, /<input type="date" id="goalDate" name="goalDate"/);
  assert.match(page, /<input type="email" id="email" name="email"/);
  assert.match(page, /<input type="checkbox" name="productUpdates" >/, 'product updates start unticked');
  assert.match(page, /<input type="checkbox" name="creditLine" >/, 'the credit line starts unticked');
  assert.match(page, /<input type="hidden" id="timezone" name="timezone"/);
  assert.match(page, /resolvedOptions\(\)\.timeZone/);
  const response = await request(app, '/connect', form({ invite: 'valid', message: 'win', goalDate: '2027-04-21', email: 'a@b.co', productUpdates: 'on', creditLine: 'on', timezone: 'Europe/Amsterdam', consent: 'on' }));
  assert.equal(response.status, 302);
  const state = new URL(response.headers.get('location')).searchParams.get('state');
  const row = authStates.consume(state, NOW);
  assert.equal(row.pending_goal_date, '2027-04-21');
  assert.equal(row.pending_email, 'a@b.co');
  assert.equal(row.pending_product_updates, 1);
  assert.equal(row.pending_credit_line, 1);
  assert.equal(row.pending_timezone, 'Europe/Amsterdam');
});

test('the connect page rejects a past race date and keeps what was typed', async () => {
  const { app, invites } = setup();
  invites.create({ token: 'valid', now: NOW, expiresAt: NOW + 60 });
  const response = await request(app, '/connect', form({ invite: 'valid', message: 'win', goalDate: '2026-12-01', email: 'a@b.co', consent: 'on' }));
  assert.equal(response.status, 400);
  const body = await response.text();
  assert.match(body, /race date is in the past/);
  assert.match(body, /value="2026-12-01"/);
  assert.match(body, /value="a@b.co"/);
});

test('the dashboard saves goal, race date and email', async () => {
  const { db, app, athleteStore, cookie, csrf } = setup();
  makeAthlete(db);
  const response = await request(app, '/dashboard/message', {
    ...form({ csrf, message: 'win olympics', goalDate: '2027-04-21', email: 'a@b.co', productUpdates: 'on', creditLine: 'on', timezone: 'Pacific/Honolulu' }),
    headers: { ...form({}).headers, cookie },
  });
  assert.equal(response.status, 302);
  const athlete = athleteStore.get(987654);
  assert.equal(athlete.goal_date, '2027-04-21');
  assert.equal(athlete.email, 'a@b.co');
  assert.equal(athlete.product_updates_consented_at, NOW);
  assert.equal(athlete.credit_line, 1);
  assert.equal(athlete.timezone, 'Pacific/Honolulu');
  const body = await (await request(app, '/dashboard', { headers: { cookie } })).text();
  // NOW is 08:00 UTC on 15 Jan, still 22:00 on 14 Jan in Honolulu: the
  // picker's earliest date follows the athlete's timezone.
  assert.match(body, /value="2027-04-21" min="2027-01-14"/);
  assert.match(body, /name="productUpdates" checked/);
  assert.match(body, /name="creditLine" checked/);
  assert.doesNotMatch(body, /behind you/);
});

test('the dashboard tells the athlete when their race date has passed', async () => {
  const { db, app, cookie } = setup();
  makeAthlete(db, { message: 'win', goalDate: '2027-01-14' });
  const body = await (await request(app, '/dashboard', { headers: { cookie } })).text();
  assert.match(body, /Your race on 14 Jan 2027 is behind you/);
});

test('the privacy notice mentions the optional email', async () => {
  const { app } = setup();
  const body = await (await request(app, '/privacy')).text();
  assert.match(body, /email address, only if you gave one/);
  assert.match(body, /product updates/);
  assert.match(body, /timezone/);
});
