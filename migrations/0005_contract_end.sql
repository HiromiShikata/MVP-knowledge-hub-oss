CREATE TABLE IF NOT EXISTS tenant_data_deletions (tenant_id TEXT PRIMARY KEY, deleted_at TEXT NOT NULL, counts_json TEXT NOT NULL, notified_at TEXT);
