-- Opt-in "via racegoal.app" line under the athlete's goal on Strava.
ALTER TABLE athletes ADD COLUMN credit_line INTEGER NOT NULL DEFAULT 0;
ALTER TABLE oauth_states ADD COLUMN pending_credit_line INTEGER NOT NULL DEFAULT 0;
