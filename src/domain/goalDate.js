/** @typedef {import('../ports/index.js').ValidationResult} ValidationResult */

// Pure date helpers for a goal's race date. Kept apart from goal.js so
// message.js can use them without an import cycle (goal.js imports message.js).

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * A browser-reported IANA timezone, or null when missing or unknown to this
 * runtime. Never an error: JavaScript may be off, and UTC is a fine fallback.
 * @param {unknown} raw
 * @returns {string|null}
 */
export function normalizeTimezone(raw) {
  const value = String(raw ?? '').trim();
  if (value === '' || value.length > 64) return null;
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone: value }).resolvedOptions().timeZone;
  } catch {
    return null;
  }
}

/**
 * Today's calendar date for the athlete: in their timezone when we know it,
 * otherwise UTC.
 * @param {number} now unix seconds
 * @param {string|null} [timezone] IANA name
 * @returns {string} YYYY-MM-DD
 */
export function todayIn(now, timezone = null) {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone ?? 'UTC', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date(now * 1000));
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

/**
 * True from race day on: the moment the athlete should hear about setting a
 * new goal, right after the race activity itself.
 * @param {string|null|undefined} goalDate YYYY-MM-DD
 * @param {string} onDate YYYY-MM-DD
 * @returns {boolean}
 */
export function isRaceDayReached(goalDate, onDate) {
  return Boolean(goalDate) && onDate >= /** @type {string} */ (goalDate);
}
