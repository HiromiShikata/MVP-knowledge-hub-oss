export type TenantOwnedTable = (typeof tenantOwnedTables)[number];

export const tenantOwnedTables = [
	"tenants",
	"users",
	"roles",
	"role_permissions",
	"user_roles",
	"organizations",
	"user_organizations",
	"user_viewable_organizations",
	"account_invitations",
	"sessions",
	"audit_logs",
	"knowledge_sources",
	"knowledge_document_versions",
	"knowledge_questions",
	"knowledge_answer_citations",
	"knowledge_document_search",
	"knowledge_document_search_data",
	"knowledge_document_search_idx",
	"knowledge_document_search_content",
	"knowledge_document_search_docsize",
	"knowledge_document_search_config",
	"subscriptions",
	"checkout_sessions",
	"password_resets",
	"tenant_two_factor_policies",
	"user_two_factors",
	"user_backup_codes",
	"second_factor_challenges",
] as const;

export const globalTables = ["permissions", "error_notifications", "error_digests", "plans", "stripe_events", "tenant_data_deletions"] as const;
