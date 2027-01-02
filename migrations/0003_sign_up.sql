CREATE TABLE IF NOT EXISTS sign_up_requests (id TEXT PRIMARY KEY, company_name TEXT NOT NULL, name TEXT NOT NULL, email TEXT NOT NULL, password_hash TEXT, token_hash TEXT NOT NULL UNIQUE, terms_version TEXT NOT NULL, consented_at TEXT NOT NULL, expires_at TEXT NOT NULL, used_at TEXT, tenant_id TEXT, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sign_up_settings (id TEXT PRIMARY KEY, is_open INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sign_up_attempts (id TEXT PRIMARY KEY, key_hash TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS sign_up_attempts_key_hash_created_at ON sign_up_attempts (key_hash, created_at);
