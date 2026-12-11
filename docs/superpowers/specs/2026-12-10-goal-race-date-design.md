# Goal race date — Design

Feature 001-goal-race-date, 2026-12-10.

## Problem

An athlete sets a goal like "win olympics" that belongs to a race on a
specific day. racegoal keeps appending that goal to every activity forever,
including long after the race is over. The goal should carry its date, show
it in the Strava description, and stop being used once the race has passed,
with the athlete prompted to set a new goal.

## Behaviour

### Goal form (connect page and dashboard)

All fields live in the shared `messageField` partial, so both forms get them:

- **Race date** (optional, `<input type="date">`, `min` = the athlete's today).
- **Credit line** checkbox, unticked: "Add a `by racegoal.app` line under
  my goal".
- **Email** (optional): for notices about the athlete's goal and account,
  such as the race-day reminder.
- **Product updates** checkbox, unticked: "Also email me occasional racegoal
  product updates". Requires an email.
- **Timezone**: hidden field filled by a one-line inline script from
  `Intl.DateTimeFormat().resolvedOptions().timeZone`. Empty without JS.

Validation (`validateGoal` in `src/domain/goal.js`):

- date: blank → `null`; else a real `YYYY-MM-DD` not before the athlete's
  today (their timezone, UTC without one). "Your race date is in the past."
- email: blank → `null`; else `isValidEmail`.
- product updates ticked without an email → "Add your email address to get
  product updates."
- timezone: an unknown or missing zone is silently `null` (never an error);
  a save without one keeps the stored timezone.

Saving clears `goal_reminder_sent_at`, so a new goal re-arms the reminder.
Product-update consent stores when it was given and keeps that timestamp
while it stays ticked; unticking clears it.

### Strava description

The divider stays; the date is added after the goal text, and the opt-in
credit line goes below it:

```
- - - 🎯 Goal - - -
win olympics (20 Dec 2026)
by racegoal.app
```

The credit line is left off when the goal text already contains
`racegoal.app`, as the default goal does
(`APPEND_MESSAGE=Share your own race goal on racegoal.app`).

### Race day and after

Dates are compared on the activity's **local** start date
(`start_date_local`).

- **Race day:** the dated goal is appended. Right after that activity is
  handled, an athlete with an email gets the reminder (once per goal). If
  they log nothing on race day, the first later activity sends it.
- **After race day:** the default goal (`APPEND_MESSAGE`, no date) replaces
  theirs until they save a new goal.
- Sending is best-effort: a mail failure is logged, never fails the job, and
  stays unmarked so the next activity retries.

The dashboard shows a banner once the goal date is before the athlete's
today (their stored timezone): "Your race on 20 Dec 2026 is behind you.
racegoal is adding the default goal until you set a new one below."

The reminder email: subject "Race done — what's your next goal?", a short
congratulation, that the default goal is used from the day after, a link to
`${BASE_URL}/dashboard`, how to stop emails, and the support address.

### Data

- `003_goal_date.sql`: `athletes.goal_date`, `athletes.email`,
  `athletes.goal_reminder_sent_at`; `oauth_states.pending_goal_date`,
  `pending_email`.
- `004_goal_timezone_consent.sql`: `athletes.product_updates_consented_at`,
  `athletes.timezone`; `oauth_states.pending_product_updates`,
  `pending_timezone`.
- `005_credit_line.sql`: `athletes.credit_line`,
  `oauth_states.pending_credit_line`.

Existing athletes get `NULL`/0 and behave as before, apart from the new
default text. Account deletion deletes the whole row, email included.

### Privacy notice

`/privacy` lists the optional email and product-update consent and the
browser timezone. It says the email is used for service notifications about
your account and goal, and for product updates only if you ticked the box.
It explains how to stop either, and that emails go out through our
email-sending provider.

## Code shape

- `src/domain/goalDate.js` (new): `validateGoalDate(raw, today)`,
  `formatGoalDate(iso)`, `isGoalPast`, `isRaceDayReached`,
  `todayIn(now, timezone)`, `normalizeTimezone(raw)`, `localDateOf(activity)`. Separate from goal.js so message.js can use it
  without an import cycle.
- `src/domain/goal.js` (new): `validateGoalEmail`, `validateGoal` (the
  whole form, shared by connect route and athleteService), and
  `goalReminderEmail` (subject/text).
- `src/domain/message.js`: `resolveMessage(athlete, config, activityDate?)`
  returns default goal when past, otherwise goal text + ` (date)` when a
  date is set. One function, used by rules.js and connectService (seed).
- `src/domain/rules.js`: `decidePostFetch` passes the activity's local date;
  the append decision gains `remind: boolean` (past goal + email + not yet
  sent). The processor carries it out — rules stay pure.
- `src/services/athleteService.js`: `updateGoal(athleteId, {message,
  goalDate, email})` replaces `updateMessage`.
- `src/services/goalReminder.js` (new): sends the email via `mailer`,
  marks it sent on success, logs and swallows a failure.
- `src/services/activityProcessor.js`: after a successful append with
  `remind`, calls `goalReminder.send`.
- Store: `setGoal(athleteId, {message, goalDate, email}, now)`,
  `markReminderSent(athleteId, now)`; insert accepts goalDate/email.

## Decisions

1. **Date is optional.** Options: optional / required for custom goals.
   Chose optional (user's choice): no date keeps today's behaviour, so
   existing athletes are untouched. Easy to reverse.
2. **After the date: fall back to the default goal, dashboard banner, email
   if given.** User's choice over "stop appending". Easy to reverse (one
   branch in `resolveMessage`).
   *Revised after review:* the reminder now goes out right after the
   race-day activity is handled (user's request), not after the first
   post-race one.
3. **Email is a new optional field we store.** Strava doesn't expose email
   and invite requests aren't linked to athletes. Chose storing it with a
   privacy-notice update (user's choice) over skipping email. Reversible,
   but once collected it's personal data we hold.
4. **Email is unverified.** Options: double opt-in verification / no
   verification. Chose no verification: only a logged-in athlete can set it,
   and it receives at most one email per goal, so abuse value is negligible;
   verification would add tokens, a route and a second email. Revisit if
   addresses are ever used for more. Easy to add later.
5. *(Superseded by the review revision of 2: now race day.)* **Reminder is
   sent when an activity is processed, not by a scheduler.** Options: daily timer / event-driven. The app has
   no scheduler; the first post-race activity is exactly when the fallback
   kicks in, so the email explains what they just saw. Downside: an athlete
   who stops running after the race never gets the email (the dashboard
   banner still shows). Medium effort to add a timer later.
6. **Race day counts, compared on the activity's local date.** User's
   choice; `start_date_local` avoids a morning race in UTC+ zones landing
   on the previous/next day. *Revised after review:* the
   athlete's browser timezone is now stored with the goal and used for
   "today" (past-date check, date picker `min`, banner); UTC only when the
   browser sent none.
7. **Past dates are rejected on save.** A past date would immediately
   fall back to the default, which is never what someone typing it wants.
   Today is allowed. Easy to reverse.
8. **Date format `20 Dec 2026`, English, fixed.** Matches the user's
   example; the app is English-only. Easy to change.
9. **Privacy notice names the email provider.** The notice said "we do not
   use third-party data processors to store your information". Sending an
   email necessarily passes the address through the SMTP provider, so the
   notice now says the reminder is delivered through our email-sending
   provider. Worth a human read of the exact wording (legal-ish text).
   Easy to change.
10. **A failed reminder email retries on the next post-race activity.**
   Options: mark sent regardless / mark only on success. Chose only on
   success so an SMTP outage doesn't silently drop the reminder; the cost is
   at most one retry per activity until it succeeds. Easy to reverse.
11. **The dashboard button says "Save goal" (was "Save message")** since it
   now saves date and email too. The form still posts to
   `/dashboard/message` to keep the route stable. Trivial to change.
12. **Email use is broader than the reminder; product updates are a
   separate, unticked opt-in.** User wants to keep the option to send
   product updates and future notifications. Service notifications about
   the athlete's account/goal are covered by giving the email; product
   updates need their own checkbox (EU rules don't accept pre-ticked boxes
   for marketing email), with the consent time stored. Nothing sends product
   updates yet. Easy to change.
13. **Product updates without an email is a form error**, not silently
   ignored, so a ticked box never looks like it worked when it can't.
14. **Timezone comes from the browser via an inline script.** Options:
   browser / the `timezone` on Strava activities. The browser is available
   on the very first save, before any activity exists. The site has no CSP,
   so an inline script works; if a CSP is added later, this script needs a
   hash or nonce. An unknown zone is dropped silently. Easy to change.
15. **Credit line text and placement: `by racegoal.app` on its own line
   under the goal, unticked by default, and skipped when the goal text
   already contains `racegoal.app`.** User asked for an opt-in
   racegoal.app line; the wording `by racegoal.app` is the user's (changed from my `via racegoal.app`). Skipping it avoids
   "…on racegoal.app / by racegoal.app" with the new default goal. Easy to
   change (one constant in `message.js`).
16. **Three migrations (003–005) instead of one.** 004/005 were added during
   review after the local dev DB had already applied 003/004; editing an
   applied migration would leave that DB without the columns. Production
   has none of them yet, so they could be squashed before merge if you
   prefer.
17. **Production default goal changed in Coolify ahead of this merge**
   (user approved): `APPEND_MESSAGE` = "Share your own race goal on
   racegoal.app" for the racegoal app (production and preview values), app
   restarted. Live runs already get the new default with the current code.
   Reversible in Coolify.
