CREATE TABLE IF NOT EXISTS question_quota_entries (id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, counted_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS question_quota_entries_by_tenant ON question_quota_entries (tenant_id,counted_at);
INSERT OR IGNORE INTO question_quota_entries (id, tenant_id, counted_at) SELECT id, tenant_id, created_at FROM knowledge_questions;
