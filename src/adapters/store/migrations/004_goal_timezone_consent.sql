-- Consent to product update emails is separate from the service email (the
-- race-date reminder): NULL means no consent, otherwise when it was given.
ALTER TABLE athletes ADD COLUMN product_updates_consented_at INTEGER;
-- IANA timezone reported by the athlete's browser, so "today" is theirs.
ALTER TABLE athletes ADD COLUMN timezone TEXT;

ALTER TABLE oauth_states ADD COLUMN pending_product_updates INTEGER NOT NULL DEFAULT 0;
ALTER TABLE oauth_states ADD COLUMN pending_timezone TEXT;
