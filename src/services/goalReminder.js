import { goalReminderEmail } from '../domain/goal.js';

/** @typedef {import('../ports/index.js').Athlete} Athlete */
/** @typedef {import('../ports/index.js').AthleteStore} AthleteStore */
/** @typedef {import('../ports/index.js').Clock} Clock */
/** @typedef {import('../ports/index.js').Config} Config */
/** @typedef {import('../ports/index.js').Logger} Logger */
/** @typedef {import('../ports/index.js').Mailer} Mailer */

/**
 * Best-effort: the reminder is a courtesy, so a mail failure is logged and
 * left unmarked (the next post-race activity tries again) but never fails
 * the activity job that triggered it.
 * @param {{ athleteStore: AthleteStore, mailer: Mailer, config: Config, clock: Clock, logger: Logger }} deps
 */
export function createGoalReminder({ athleteStore, mailer, config, clock, logger }) {
  return {
    /** @param {Athlete} athlete @returns {Promise<boolean>} whether it was sent */
    async send(athlete) {
      if (!athlete.email || !athlete.goal_date) return false;
      try {
        await mailer.send({ to: athlete.email, ...goalReminderEmail({ goal_date: athlete.goal_date }, config) });
      } catch (error) {
        logger.error('goal-reminder.failed', {
          athleteId: athlete.athlete_id, error: error instanceof Error ? error.message : String(error),
        });
        return false;
      }
      athleteStore.markReminderSent(athlete.athlete_id, clock.now());
      logger.info('goal-reminder.sent', { athleteId: athlete.athlete_id });
      return true;
    },
  };
}
