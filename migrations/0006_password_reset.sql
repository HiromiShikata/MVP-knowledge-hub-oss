CREATE TABLE IF NOT EXISTS password_resets (id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, user_id TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE, expires_at TEXT NOT NULL, used_at TEXT, claim_id TEXT, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS password_resets_user_created ON password_resets(user_id,created_at);
