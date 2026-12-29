CREATE TABLE IF NOT EXISTS user_two_factors (user_id TEXT PRIMARY KEY, secret_ciphertext TEXT, pending_secret_ciphertext TEXT, enabled_at TEXT, last_time_step INTEGER, failed_attempt_count INTEGER NOT NULL DEFAULT 0, locked_until TEXT);
CREATE TABLE IF NOT EXISTS user_backup_codes (user_id TEXT NOT NULL, code_hash TEXT NOT NULL, used_at TEXT, created_at TEXT NOT NULL, PRIMARY KEY (user_id, code_hash));
CREATE TABLE IF NOT EXISTS second_factor_challenges (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, token_hash TEXT NOT NULL, expires_at TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS second_factor_challenges_token_hash ON second_factor_challenges(token_hash);
CREATE TABLE IF NOT EXISTS tenant_two_factor_policies (tenant_id TEXT PRIMARY KEY, required INTEGER NOT NULL DEFAULT 0);
