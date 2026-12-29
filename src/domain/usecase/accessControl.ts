import type { Actor } from "../entity/Actor";
import type { PermissionCode } from "../entity/Permission";
import type { Tenant } from "../entity/Tenant";
import { canViewOrganizationScoped } from "../policy/organizationPolicy";
import { actorCan, canGrantPermissions } from "../policy/permissionPolicy";
import type { AuditLogRepository } from "./adapter-interface/AuditLogRepository";
import type { Clock } from "./adapter-interface/Clock";
import type { RoleWithPermissions } from "./adapter-interface/RoleRepository";
import type { UserWithAssignments } from "./adapter-interface/UserRepository";
import type { CurrentUser } from "./CurrentUser";
import { DomainError } from "./DomainError";
import type { AuditAction } from "./output";

export const isUnrestricted = (actor: Actor) => actor.isSuperAdmin || actor.roles.some((role) => role.isOwner);

export const requireSuperAdmin = (current: CurrentUser) => {
	if (!current.actor.isSuperAdmin) throw new DomainError("forbidden");
};

export const requirePermission = (current: CurrentUser, tenant: Tenant, ...anyOf: PermissionCode[]) => {
	const isOwnerOfTenant = current.actor.tenantId === tenant.id && current.actor.roles.some((role) => role.isOwner);
	if (!isOwnerOfTenant && !anyOf.some((permission) => actorCan(current.actor, permission, tenant.id))) throw new DomainError("forbidden");
};

export const isWithinScope = (actor: Actor, tenantId: string, organizationIds: string[]) => canViewOrganizationScoped(actor, tenantId, organizationIds);

export const canSeeUser = (current: CurrentUser, user: UserWithAssignments) =>
	user.id === current.user.id || (user.tenantId !== null && isWithinScope(current.actor, user.tenantId, user.organizationIds));

export const requireAssignableOrganizations = (actor: Actor, previousIds: string[], nextIds: string[]) => {
	if (isUnrestricted(actor)) return;
	const changed = [...previousIds.filter((id) => !nextIds.includes(id)), ...nextIds.filter((id) => !previousIds.includes(id))];
	if (!changed.every((id) => actor.viewableOrganizationIds.includes(id))) throw new DomainError("permission_not_held");
};

export const requireGrantableRoles = (actor: Actor, tenantId: string, roles: RoleWithPermissions[]) => {
	const grantable = roles.every((role) => (role.isOwner ? isUnrestricted(actor) : canGrantPermissions(actor, role.permissions, tenantId)));
	if (!grantable) throw new DomainError("permission_not_held");
};

export const recordAuditLog = (
	auditLogs: AuditLogRepository,
	entry: { tenantId: string | null; actorUserId: string; action: AuditAction; targetType: string; targetId: string; targetLabel: string },
	clock: Clock,
) => auditLogs.insert({ ...entry, id: crypto.randomUUID(), createdAt: clock.now().toISOString() });
