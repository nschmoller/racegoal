-- A goal can belong to a race on a specific day (ISO YYYY-MM-DD, the
-- athlete's own calendar date). After it, the default goal is used and the
-- athlete is reminded once by email if they left an address.
ALTER TABLE athletes ADD COLUMN goal_date TEXT;
ALTER TABLE athletes ADD COLUMN email TEXT;
ALTER TABLE athletes ADD COLUMN goal_reminder_sent_at INTEGER;

ALTER TABLE oauth_states ADD COLUMN pending_goal_date TEXT;
ALTER TABLE oauth_states ADD COLUMN pending_email TEXT;
