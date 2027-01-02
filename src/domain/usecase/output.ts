import type { PermissionCode } from "../entity/Permission";
import type { TenantStatus } from "../entity/Tenant";
import type { UserStatus } from "../entity/User";

export type MeResponse = {
	id: string;
	name: string;
	email: string;
	isSuperAdmin: boolean;
	isOwner: boolean;
	tenant: { id: string; slug: string; name: string } | null;
	permissions: PermissionCode[];
	viewableOrganizationIds: string[];
};
export type PagedResponse<Item> = { items: Item[]; total: number };
export type InvitationResponse = { invitationPath: string; expiresAt: string };
export type InvitationDetailResponse = { tenantName: string; name: string; email: string };
export type OwnerStatus = "none" | "invited" | "active";
export type TenantResponse = {
	id: string;
	slug: string;
	name: string;
	websiteUrl: string | null;
	status: TenantStatus;
	createdAt: string;
	ownerStatus: OwnerStatus;
	userCount: number;
};
export type NamedReference = { id: string; name: string };
export type UserResponse = {
	id: string;
	name: string;
	email: string;
	status: UserStatus;
	tenantName: string;
	roles: { id: string; name: string; isOwner: boolean }[];
	organizations: NamedReference[];
	viewableOrganizations: NamedReference[];
};
export type RoleResponse = { id: string; name: string; isOwner: boolean; permissions: PermissionCode[]; userCount: number };
export type OrganizationResponse = { id: string; name: string; parentOrganizationId: string | null; memberCount: number };
export type SettingsResponse = { name: string; notificationEmail: string | null };
export type AuditAction =
	| "tenant.created"
	| "tenant.suspended"
	| "tenant.resumed"
	| "setting.updated"
	| "invitation.issued"
	| "invitation.accepted"
	| "password_reset.requested"
	| "password_reset.completed"
	| "user.created"
	| "user.enabled"
	| "user.disabled"
	| "user.roles_changed"
	| "user.organizations_changed"
	| "user.imported"
	| "role.created"
	| "role.updated"
	| "organization.created"
	| "organization.updated"
	| "organization.deleted"
	| "organization.imported"
	| "two_factor.enrollment_started"
	| "knowledgeSource.created"
	| "knowledgeSource.refreshed"
	| "billing.checkout_started"
	| "billing.portal_opened"
	| "billing.subscription_started"
	| "billing.subscription_suspended"
	| "billing.subscription_resumed"
	| "billing.subscription_schedule_changed"
	| "billing.subscription_ended"
	| "billing.duplicate_subscription_cancelled"
	| "two_factor.enabled"
	| "two_factor.disabled"
	| "two_factor.reset"
	| "two_factor_policy.updated"
	| "tenant.data_exported"
	| "sign_up.opened"
	| "sign_up.closed";
export type SignUpSettingsResponse = { isOpen: boolean };
export type SignUpConfirmationResponse = { tenant: { id: string; slug: string; name: string }; user: { id: string; email: string } };
export type AuditLogResponse = { id: string; createdAt: string; actorName: string; action: AuditAction; targetType: string; targetLabel: string };
export type SummaryResponse = { activeUserCount: number; invitedUserCount: number; roleCount: number };
export type ImportRowError = { line: number; code: string };
export type OrganizationImportResponse = { created: number; updated: number };
export type UserImportResponse = { created: { email: string; invitationPath: string }[]; updated: string[] };
