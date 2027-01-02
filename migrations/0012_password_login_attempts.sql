CREATE TABLE IF NOT EXISTS password_login_attempts (email TEXT PRIMARY KEY, failed_attempt_count INTEGER NOT NULL DEFAULT 0, locked_until TEXT);
