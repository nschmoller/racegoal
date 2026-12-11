import { validateMessage } from './message.js';
import { validateGoalDate, formatGoalDate, normalizeTimezone, todayIn } from './goalDate.js';
import { isValidEmail } from './email.js';

/** @typedef {import('../ports/index.js').ValidationResult} ValidationResult */
/** @typedef {import('../ports/index.js').Goal} Goal */

// RFC 5321 caps a forward path at 254 characters.
export const MAX_EMAIL_LENGTH = 254;

/**
 * @param {string|null|undefined} raw
 * @returns {ValidationResult}
 */
export function validateGoalEmail(raw) {
  const value = String(raw ?? '').trim();
  if (value === '') return { ok: true, value: null };
  if (value.length > MAX_EMAIL_LENGTH || !isValidEmail(value)) {
    return { ok: false, error: 'Please enter a valid email address, or leave it blank.' };
  }
  return { ok: true, value };
}

/** @param {unknown} value @returns {boolean} */
const isChecked = (value) => value === 'on' || value === true;

/**
 * Validates the whole goal form, shared by the connect page and the dashboard.
 * "Today" for the past-date check is the athlete's own, from the timezone
 * their browser reported (UTC without one).
 * @param {{ message?: unknown, goalDate?: unknown, email?: unknown, productUpdates?: unknown, creditLine?: unknown, timezone?: unknown }} raw
 * @param {number} now unix seconds
 * @returns {{ ok: true, value: Goal } | { ok: false, error: string }}
 */
export function validateGoal(raw, now) {
  const timezone = normalizeTimezone(raw.timezone);
  const message = validateMessage(/** @type {any} */ (raw.message));
  if (!message.ok) return message;
  const goalDate = validateGoalDate(/** @type {any} */ (raw.goalDate), todayIn(now, timezone));
  if (!goalDate.ok) return goalDate;
  const email = validateGoalEmail(/** @type {any} */ (raw.email));
  if (!email.ok) return email;
  // An HTML checkbox posts "on" when ticked and nothing at all otherwise.
  const productUpdates = isChecked(raw.productUpdates);
  const creditLine = isChecked(raw.creditLine);
  if (productUpdates && email.value === null) {
    return { ok: false, error: 'Add your email address to get product updates.' };
  }
  return {
    ok: true,
    value: { message: message.value, goalDate: goalDate.value, email: email.value, productUpdates, creditLine, timezone },
  };
}

/**
 * The one email an athlete gets once race day has come, sent right after
 * their race activity is handled.
 * @param {{ goal_date: string }} athlete
 * @param {{ baseUrl: string, supportEmail: string, appendMessage: string }} config
 * @returns {{ subject: string, text: string }}
 */
export function goalReminderEmail(athlete, config) {
  return {
    subject: "Race done — what's your next goal?",
    text: [
      `Your race on ${formatGoalDate(athlete.goal_date)} is done. Well done!`,
      '',
      `From the day after your race, racegoal adds the default goal to your runs until you set a new one: "${config.appendMessage}".`,
      '',
      `Set your next goal: ${config.baseUrl}/dashboard`,
      '',
      'You get this because you gave racegoal your email address. To stop emails, clear the email field on your dashboard.',
      `Questions? ${config.supportEmail}`,
    ].join('\n'),
  };
}
