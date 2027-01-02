import type { TenantOwnedTable } from "../usecase/tenantOwnedTables";
import { tenantOwnedTables } from "../usecase/tenantOwnedTables";

export type TenantScope = "tenant_row" | "tenant_column" | "users_of_tenant" | "roles_of_tenant" | "versions_of_tenant";

export type ExportedTablePolicy = {
	table: TenantOwnedTable;
	exported: true;
	scope: TenantScope;
	columns: readonly string[];
	excludedColumns: readonly string[];
};

export type DeletedOnlyTablePolicy = { table: TenantOwnedTable; exported: false; scope: TenantScope; reason: string };

export type DerivedTablePolicy = { table: TenantOwnedTable; exported: false; scope: null; reason: string };

export type TenantTablePolicy = ExportedTablePolicy | DeletedOnlyTablePolicy | DerivedTablePolicy;

const tenantColumn = (table: TenantOwnedTable, columns: string[], excludedColumns: string[] = []): ExportedTablePolicy => ({
	table,
	exported: true,
	scope: "tenant_column",
	columns,
	excludedColumns,
});

export const tenantTablePolicies: Record<TenantOwnedTable, TenantTablePolicy> = {
	tenants: {
		table: "tenants",
		exported: true,
		scope: "tenant_row",
		columns: ["id", "slug", "name", "website_url", "status", "notification_email", "created_at"],
		excludedColumns: [],
	},
	users: tenantColumn("users", ["id", "tenant_id", "name", "email", "status", "is_super_admin", "consented_at", "created_at"], ["password_hash"]),
	roles: tenantColumn("roles", ["id", "tenant_id", "name", "is_owner", "created_at"]),
	role_permissions: { table: "role_permissions", exported: true, scope: "roles_of_tenant", columns: ["role_id", "permission_code"], excludedColumns: [] },
	user_roles: { table: "user_roles", exported: true, scope: "users_of_tenant", columns: ["user_id", "role_id"], excludedColumns: [] },
	organizations: tenantColumn("organizations", ["id", "tenant_id", "name", "parent_organization_id", "created_at"]),
	user_organizations: { table: "user_organizations", exported: true, scope: "users_of_tenant", columns: ["user_id", "organization_id"], excludedColumns: [] },
	user_viewable_organizations: {
		table: "user_viewable_organizations",
		exported: true,
		scope: "users_of_tenant",
		columns: ["user_id", "organization_id"],
		excludedColumns: [],
	},
	account_invitations: tenantColumn(
		"account_invitations",
		["id", "tenant_id", "user_id", "issued_by_user_id", "expires_at", "used_at", "created_at"],
		["token_hash"],
	),
	sessions: { table: "sessions", exported: false, scope: "users_of_tenant", reason: "sign-in sessions are credentials" },
	audit_logs: tenantColumn("audit_logs", ["id", "tenant_id", "actor_user_id", "action", "target_type", "target_id", "target_label", "created_at"]),
	knowledge_sources: tenantColumn("knowledge_sources", ["id", "tenant_id", "organization_id", "url", "current_version_id", "last_fetched_at", "created_at"]),
	knowledge_document_versions: tenantColumn("knowledge_document_versions", [
		"id",
		"tenant_id",
		"source_id",
		"version_number",
		"title",
		"body",
		"content_hash",
		"fetched_at",
	]),
	knowledge_questions: tenantColumn("knowledge_questions", ["id", "tenant_id", "user_id", "question", "status", "answer", "created_at"]),
	knowledge_answer_citations: tenantColumn("knowledge_answer_citations", ["id", "tenant_id", "question_id", "citation_number", "version_id"]),
	question_quota_entries: {
		table: "question_quota_entries",
		exported: false,
		scope: "tenant_column",
		reason: "question quota counter derived from knowledge_questions",
	},
	knowledge_document_search: {
		table: "knowledge_document_search",
		exported: false,
		scope: "versions_of_tenant",
		reason: "full-text index derived from knowledge_document_versions",
	},
	knowledge_document_search_data: {
		table: "knowledge_document_search_data",
		exported: false,
		scope: null,
		reason: "shadow table of knowledge_document_search",
	},
	knowledge_document_search_idx: { table: "knowledge_document_search_idx", exported: false, scope: null, reason: "shadow table of knowledge_document_search" },
	knowledge_document_search_content: {
		table: "knowledge_document_search_content",
		exported: false,
		scope: null,
		reason: "shadow table of knowledge_document_search",
	},
	knowledge_document_search_docsize: {
		table: "knowledge_document_search_docsize",
		exported: false,
		scope: null,
		reason: "shadow table of knowledge_document_search",
	},
	knowledge_document_search_config: {
		table: "knowledge_document_search_config",
		exported: false,
		scope: null,
		reason: "shadow table of knowledge_document_search",
	},
	subscriptions: tenantColumn("subscriptions", [
		"stripe_subscription_id",
		"tenant_id",
		"plan_id",
		"stripe_customer_id",
		"status",
		"cancel_at_period_end",
		"current_period_end",
		"ended_at",
		"last_event_created",
		"created_at",
		"updated_at",
	]),
	checkout_sessions: {
		table: "checkout_sessions",
		exported: false,
		scope: "tenant_column",
		reason: "the stored checkout URL is a live link to a payment page",
	},
	password_resets: {
		table: "password_resets",
		exported: false,
		scope: "tenant_column",
		reason: "password reset tokens are credentials",
	},
	tenant_two_factor_policies: tenantColumn("tenant_two_factor_policies", ["tenant_id", "required"]),
	user_two_factors: {
		table: "user_two_factors",
		exported: false,
		scope: "users_of_tenant",
		reason: "two-factor secrets are credentials",
	},
	user_backup_codes: {
		table: "user_backup_codes",
		exported: false,
		scope: "users_of_tenant",
		reason: "backup code hashes are credentials",
	},
	second_factor_challenges: {
		table: "second_factor_challenges",
		exported: false,
		scope: "users_of_tenant",
		reason: "second factor challenge token hashes are credentials",
	},
	tenant_sso_configurations: {
		table: "tenant_sso_configurations",
		exported: false,
		scope: "tenant_column",
		reason: "the client secret is a credential",
	},
	sso_transactions: {
		table: "sso_transactions",
		exported: false,
		scope: "tenant_column",
		reason: "in-flight login records hold credentials",
	},
};

export const tenantDeletionOrder: readonly TenantOwnedTable[] = [
	"sessions",
	"password_resets",
	"second_factor_challenges",
	"user_backup_codes",
	"user_two_factors",
	"user_roles",
	"user_organizations",
	"user_viewable_organizations",
	"role_permissions",
	"knowledge_document_search",
	"knowledge_answer_citations",
	"question_quota_entries",
	"knowledge_questions",
	"knowledge_document_versions",
	"knowledge_sources",
	"account_invitations",
	"audit_logs",
	"checkout_sessions",
	"subscriptions",
	"sso_transactions",
	"tenant_sso_configurations",
	"tenant_two_factor_policies",
	"organizations",
	"roles",
	"users",
	"tenants",
];

export const exportedTablePolicies: ExportedTablePolicy[] = tenantOwnedTables.flatMap((table) => {
	const policy = tenantTablePolicies[table];
	return policy.exported ? [policy] : [];
});

export const isContractEndEnabled = (value: string | undefined) => value === "true";

export const retentionMilliseconds = 90 * 24 * 60 * 60 * 1000;

export type ContractState = { tenantId: string; latestEndedAt: string | null; hasLiveSubscription: boolean };

export const isDeletionDue = (state: ContractState, now: Date) =>
	!state.hasLiveSubscription && state.latestEndedAt !== null && now.getTime() - Date.parse(state.latestEndedAt) > retentionMilliseconds;
