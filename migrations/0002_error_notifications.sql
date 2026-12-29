CREATE TABLE IF NOT EXISTS error_notifications (fingerprint TEXT NOT NULL, day TEXT NOT NULL, source TEXT NOT NULL, kind TEXT NOT NULL, occurrences INTEGER NOT NULL, PRIMARY KEY (fingerprint, day));
CREATE TABLE IF NOT EXISTS error_digests (day TEXT NOT NULL PRIMARY KEY, state TEXT NOT NULL CHECK (state IN ('sending', 'sent', 'failed')), claimed_at TEXT NOT NULL);
