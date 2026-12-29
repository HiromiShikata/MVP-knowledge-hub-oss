import type { PermissionCode } from "../entity/Permission";
import type { Tenant } from "../entity/Tenant";
import { canGrantPermissions } from "../policy/permissionPolicy";
import { recordAuditLog, requirePermission } from "./accessControl";
import type { Clock } from "./adapter-interface/Clock";
import type { Repositories } from "./adapter-interface/Repositories";
import type { RoleWithPermissions } from "./adapter-interface/RoleRepository";
import type { CurrentUser } from "./CurrentUser";
import { DomainError } from "./DomainError";
import { type Input, requirePermissionList, requireText } from "./input";
import type { RoleResponse } from "./output";

export class RoleUseCase {
	constructor(
		private readonly repositories: Repositories,
		private readonly clock: Clock,
	) {}

	async list(current: CurrentUser, tenant: Tenant): Promise<RoleResponse[]> {
		requirePermission(current, tenant, "role.manage", "member.manage");
		const users = await this.repositories.users.listByTenant(tenant.id);
		return (await this.repositories.roles.listByTenant(tenant.id)).map(({ id, name, isOwner, permissions }) => ({
			id,
			name,
			isOwner,
			permissions,
			userCount: users.filter((user) => user.roleIds.includes(id)).length,
		}));
	}

	async get(current: CurrentUser, tenant: Tenant, roleId: string): Promise<RoleResponse> {
		const role = (await this.list(current, tenant)).find((candidate) => candidate.id === roleId);
		if (!role) throw new DomainError("not_found");
		return role;
	}

	async create(current: CurrentUser, tenant: Tenant, input: Input) {
		requirePermission(current, tenant, "role.manage");
		const role: RoleWithPermissions = {
			id: crypto.randomUUID(),
			tenantId: tenant.id,
			name: requireText(input.name),
			isOwner: false,
			permissions: requirePermissionList(input.permissions),
			createdAt: this.clock.now().toISOString(),
		};
		this.requireGrantable(current, tenant, role.permissions);
		await this.requireFreeName(tenant, role.id, role.name);
		await this.repositories.roles.insert(role);
		await this.record(current, role, "role.created");
		return { id: role.id, name: role.name, permissions: role.permissions };
	}

	async update(current: CurrentUser, tenant: Tenant, roleId: string, input: Input) {
		requirePermission(current, tenant, "role.manage");
		const role = await this.repositories.roles.findById(roleId);
		if (!role || role.tenantId !== tenant.id) throw new DomainError("not_found");
		if (role.isOwner) throw new DomainError("owner_role_fixed");
		const next = { ...role, name: requireText(input.name), permissions: requirePermissionList(input.permissions) };
		this.requireGrantable(current, tenant, [...role.permissions, ...next.permissions]);
		await this.requireFreeName(tenant, role.id, next.name);
		await this.repositories.roles.update(next);
		await this.record(current, next, "role.updated");
		return { id: next.id, name: next.name, permissions: next.permissions };
	}

	private requireGrantable(current: CurrentUser, tenant: Tenant, permissions: PermissionCode[]) {
		if (!canGrantPermissions(current.actor, permissions, tenant.id)) throw new DomainError("permission_not_held");
	}

	private async requireFreeName(tenant: Tenant, roleId: string, name: string) {
		const roles = await this.repositories.roles.listByTenant(tenant.id);
		if (name.toLowerCase() === "owner" || roles.some((role) => role.name === name && role.id !== roleId)) throw new DomainError("name_taken");
	}

	private record(current: CurrentUser, role: RoleWithPermissions, action: "role.created" | "role.updated") {
		return recordAuditLog(
			this.repositories.auditLogs,
			{
				tenantId: role.tenantId,
				actorUserId: current.user.id,
				action,
				targetType: "role",
				targetId: role.id,
				targetLabel: role.name,
			},
			this.clock,
		);
	}
}
