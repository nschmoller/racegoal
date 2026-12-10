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

- New optional **Race date** field (`<input type="date" name="goalDate">`)
  under the goal textarea, in the shared `messageField` partial so both forms
  get it.
- New optional **Email** field ("Email me when my race date has passed"),
  also in the shared partial. Only meaningful with a date, but accepted
  either way (it's simply never used without one).
- Validation (domain, `src/domain/goal.js`):
  - date: blank → `null`; otherwise must be a valid `YYYY-MM-DD` calendar
    date, not before today (UTC). Error: "Your race date is in the past."
  - a date with a blank goal text is allowed (the default goal gets that
    date). Recommended copy in the hint makes this clear.
  - email: blank → `null`; otherwise `isValidEmail` from `domain/email.js`.
- Saving the dashboard form writes message, date and email together and
  clears `goal_reminder_sent_at`, so a new goal re-arms the reminder.

### Strava description

The divider stays; the date is added after the goal text:

```
- - - 🎯 Goal - - -
win olympics (20 Dec 2026)
```

Date format: `D Mon YYYY` in English (`20 Dec 2026`), formatted from the
stored ISO date without timezone conversion. No date → unchanged from today.

### After the race date

An activity is "after the race" when its **local** start date
(`start_date_local`, the athlete's wall-clock date) is later than the goal
date. Race day itself still gets the goal.

For an activity after the race:

1. The **default goal** (`APPEND_MESSAGE`, no date) is appended instead of
   the athlete's goal — `resolveMessage` decides this.
2. If the athlete has an email and no reminder has been sent for this goal,
   one email is sent and `goal_reminder_sent_at` is set. Sending is
   best-effort: a mail failure is logged and never fails the activity job.

The dashboard shows a banner whenever the goal date is before today (UTC):
"Your race on 20 Dec 2026 is behind you. racegoal is adding the default goal
until you set a new one." It appears above the form.

The reminder email:

- Subject: "Your race is done — what's your next goal?"
- Text: short congratulation, that the default goal is being used now, and
  a link to `${BASE_URL}/dashboard` to set a new one. Plus the support
  address and how to stop these emails (clear the email field).

### Data

Migration `003_goal_date.sql`:

- `athletes.goal_date TEXT` (ISO `YYYY-MM-DD`, nullable)
- `athletes.email TEXT` (nullable)
- `athletes.goal_reminder_sent_at INTEGER` (nullable)
- `oauth_states.pending_goal_date TEXT`, `oauth_states.pending_email TEXT`
  so the connect form carries them through OAuth like `pending_message`.

Existing athletes get `NULL`s and behave exactly as today. Account deletion
already deletes the whole athlete row, so the email goes with it.

### Privacy notice

`/privacy` lists the email as optional data: what it is for (one reminder
per goal), that it is deleted with the account, and that clearing the field
removes it.

## Code shape

- `src/domain/goalDate.js` (new): `validateGoalDate(raw, today)`,
  `formatGoalDate(iso)`, `isGoalPast(goalDate, onDate)`, `todayUtc(now)`,
  `localDateOf(activity)`. Separate from goal.js so message.js can use it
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
3. **Email is a new optional field we store.** Strava doesn't expose email
   and invite requests aren't linked to athletes. Chose storing it with a
   privacy-notice update (user's choice) over skipping email. Reversible,
   but once collected it's personal data we hold.
4. **Email is unverified.** Options: double opt-in verification / no
   verification. Chose no verification: only a logged-in athlete can set it,
   and it receives at most one email per goal, so abuse value is negligible;
   verification would add tokens, a route and a second email. Revisit if
   addresses are ever used for more. Easy to add later.
5. **Reminder is sent when the first post-race activity is processed,
   not by a scheduler.** Options: daily timer / event-driven. The app has
   no scheduler; the first post-race activity is exactly when the fallback
   kicks in, so the email explains what they just saw. Downside: an athlete
   who stops running after the race never gets the email (the dashboard
   banner still shows). Medium effort to add a timer later.
6. **Race day counts, compared on the activity's local date.** User's
   choice; `start_date_local` avoids a morning race in UTC+ zones landing
   on the previous/next day. Dashboard banner uses UTC today (no athlete
   timezone known), so it may appear a few hours early/late. Easy to change.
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
