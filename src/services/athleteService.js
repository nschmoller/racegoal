import { validateGoal } from '../domain/goal.js';

/** @typedef {import('../ports/index.js').AthleteStore} AthleteStore */
/** @typedef {import('../ports/index.js').Clock} Clock */
/** @typedef {import('../ports/index.js').Logger} Logger */

/**
 * Account deletion lives in dataDeletionService.js, not here — it is one
 * action shared by the user's own request, the deauthorization webhook, and a
 * detected auth failure, so it has a single home.
 * @param {{athleteStore: AthleteStore, clock: Clock, logger: Logger}} deps
 */
export function createAthleteService({ athleteStore, clock, logger }) {
  return {
    /**
     * Saves the whole goal form at once. Saving always re-arms the reminder,
     * since it is the athlete telling us about their next goal.
     * @param {number} athleteId
     * @param {{ message?: unknown, goalDate?: unknown, email?: unknown, productUpdates?: unknown, creditLine?: unknown, timezone?: unknown }} raw
     * @returns {{ ok: true } | { ok: false, error: string }}
     */
    updateGoal(athleteId, raw) {
      const validated = validateGoal(raw, clock.now());
      if (!validated.ok) return { ok: false, error: validated.error };
      athleteStore.setGoal(athleteId, validated.value, clock.now());
      logger.info('athlete.goal-changed', {
        athleteId, usingDefault: validated.value.message === null,
        hasDate: validated.value.goalDate !== null, hasEmail: validated.value.email !== null,
        productUpdates: validated.value.productUpdates, creditLine: validated.value.creditLine,
      });
      return { ok: true };
    },
  };
}
