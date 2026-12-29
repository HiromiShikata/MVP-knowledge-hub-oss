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
] as const;

export const globalTables = ["permissions", "error_notifications", "error_digests"] as const;
