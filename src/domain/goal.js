import { validateMessage } from './message.js';
import { validateGoalDate, formatGoalDate } from './goalDate.js';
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

/**
 * Validates the whole goal form, shared by the connect page and the dashboard.
 * @param {{ message?: unknown, goalDate?: unknown, email?: unknown }} raw
 * @param {string} today YYYY-MM-DD
 * @returns {{ ok: true, value: Goal } | { ok: false, error: string }}
 */
export function validateGoal(raw, today) {
  const message = validateMessage(/** @type {any} */ (raw.message));
  if (!message.ok) return message;
  const goalDate = validateGoalDate(/** @type {any} */ (raw.goalDate), today);
  if (!goalDate.ok) return goalDate;
  const email = validateGoalEmail(/** @type {any} */ (raw.email));
  if (!email.ok) return email;
  return { ok: true, value: { message: message.value, goalDate: goalDate.value, email: email.value } };
}

/**
 * The one email an athlete gets when their race date has passed.
 * @param {{ goal_date: string }} athlete
 * @param {{ baseUrl: string, supportEmail: string, appendMessage: string }} config
 * @returns {{ subject: string, text: string }}
 */
export function goalReminderEmail(athlete, config) {
  return {
    subject: "Your race is done — what's your next goal?",
    text: [
      `Your race on ${formatGoalDate(athlete.goal_date)} is behind you. Well done!`,
      '',
      `Until you set a new goal, racegoal adds the default goal to your runs: "${config.appendMessage}".`,
      '',
      `Set your next goal: ${config.baseUrl}/dashboard`,
      '',
      'This is the only email racegoal sends about this goal. To stop these emails, clear the email field on your dashboard.',
      `Questions? ${config.supportEmail}`,
    ].join('\n'),
  };
}
