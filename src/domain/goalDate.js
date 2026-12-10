/** @typedef {import('../ports/index.js').ValidationResult} ValidationResult */

// Pure date helpers for a goal's race date. Kept apart from goal.js so
// message.js can use them without an import cycle (goal.js imports message.js).

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** @param {number} now unix seconds @returns {string} YYYY-MM-DD in UTC */
export function todayUtc(now) {
  return new Date(now * 1000).toISOString().slice(0, 10);
}

/**
 * The athlete's own calendar date for an activity. Strava's `start_date_local`
 * is wall-clock time labelled as UTC, so its date part is the local date.
 * @param {{ start_date: string, start_date_local?: string }} activity
 * @returns {string} YYYY-MM-DD
 */
export function localDateOf(activity) {
  return (activity.start_date_local ?? activity.start_date).slice(0, 10);
}

/** @param {string} iso @returns {boolean} */
function isCalendarDate(iso) {
  const match = ISO_DATE.exec(iso);
  if (!match) return false;
  const [year, month, day] = /** @type {[number, number, number]} */ (match.slice(1).map(Number));
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/**
 * @param {string|null|undefined} raw
 * @param {string} today YYYY-MM-DD
 * @returns {ValidationResult}
 */
export function validateGoalDate(raw, today) {
  const value = String(raw ?? '').trim();
  if (value === '') return { ok: true, value: null };
  if (!isCalendarDate(value)) return { ok: false, error: 'Please enter a valid race date.' };
  // ISO dates compare correctly as strings.
  if (value < today) return { ok: false, error: 'Your race date is in the past.' };
  return { ok: true, value };
}

/** @param {string} iso YYYY-MM-DD @returns {string} e.g. "20 Dec 2026" */
export function formatGoalDate(iso) {
  const [year, month, day] = /** @type {[number, number, number]} */ (iso.split('-').map(Number));
  return `${day} ${MONTHS[month - 1]} ${year}`;
}

/**
 * Race day itself still counts: only a later date is past the goal.
 * @param {string|null|undefined} goalDate YYYY-MM-DD
 * @param {string} onDate YYYY-MM-DD
 * @returns {boolean}
 */
export function isGoalPast(goalDate, onDate) {
  return Boolean(goalDate) && onDate > /** @type {string} */ (goalDate);
}
