import type { Tenant } from "../entity/Tenant";
import type { User } from "../entity/User";
import { prepareInvitation } from "./AccountInvitationUseCase";
import {
	canSeeUser,
	isWithinScope,
	recordAuditLog,
	requireAssignableOrganizations,
	requireGrantableRoles,
	requirePermission,
	requireSuperAdmin,
} from "./accessControl";
import type { Clock } from "./adapter-interface/Clock";
import type { Repositories } from "./adapter-interface/Repositories";
import type { UserAssignments, UserWithAssignments } from "./adapter-interface/UserRepository";
import type { CurrentUser } from "./CurrentUser";
import { DomainError } from "./DomainError";
import { type Input, requireEmail, requireIdList, requireText } from "./input";
import type { AuditAction, InvitationResponse, UserResponse } from "./output";

export class UserUseCase {
	constructor(
		private readonly repositories: Repositories,
		private readonly clock: Clock,
	) {}

	async list(current: CurrentUser, tenant: Tenant): Promise<UserResponse[]> {
		requirePermission(current, tenant, "member.manage");
		const users = await this.repositories.users.listByTenant(tenant.id);
		return this.toResponses(
			tenant,
			users.filter((user) => canSeeUser(current, user)),
		);
	}

	async listAll(current: CurrentUser): Promise<UserResponse[]> {
		requireSuperAdmin(current);
		const users = await this.repositories.users.listAll();
		const responses: UserResponse[] = [];
		for (const tenant of await this.repositories.tenants.listWithMembership()) {
			responses.push(
				...(await this.toResponses(
					tenant,
					users.filter((user) => user.tenantId === tenant.id),
				)),
			);
		}
		return responses;
	}

	async create(current: CurrentUser, tenant: Tenant, input: Input) {
		requirePermission(current, tenant, "member.manage");
		const assignments: UserAssignments = {
			roleIds: requireIdList(input.roleIds),
			organizationIds: requireIdList(input.organizationIds),
			viewableOrganizationIds: requireIdList(input.viewableOrganizationIds),
		};
		await this.requireValidRoles(current, tenant, [], assignments.roleIds);
		await this.requireValidOrganizations(current, tenant, [], assignments.organizationIds);
		await this.requireValidOrganizations(current, tenant, [], assignments.viewableOrganizationIds);
		return this.insertInvited(current, tenant, requireText(input.name), requireEmail(input.email), assignments);
	}

	async createOwner(current: CurrentUser, tenant: Tenant, input: Input) {
		requireSuperAdmin(current);
		const roles = await this.repositories.roles.listByTenant(tenant.id);
		return this.insertInvited(current, tenant, requireText(input.name), requireEmail(input.email), {
			roleIds: roles.filter((role) => role.isOwner).map((role) => role.id),
			organizationIds: [],
			viewableOrganizationIds: [],
		});
	}

	async reissueInvitation(current: CurrentUser, tenant: Tenant, userId: string): Promise<InvitationResponse> {
		const user = await this.requireManageableUser(current, tenant, userId);
		if (user.status !== "invited") throw new DomainError("invalid_input");
		const { invitation, response } = await prepareInvitation(tenant.id, user.id, current.user.id, this.clock);
		await this.repositories.invitations.markAllUsedByUser(user.id, invitation.createdAt);
		await this.repositories.invitations.insert(invitation);
		await this.record(current, tenant, user, "invitation.issued");
		return response;
	}

	async updateStatus(current: CurrentUser, tenant: Tenant, userId: string, input: Input) {
		const user = await this.requireManageableUser(current, tenant, userId);
		if (input.status !== "active" && input.status !== "disabled") throw new DomainError("invalid_input");
		if (input.status === "disabled") {
			if (user.id === current.user.id) throw new DomainError("cannot_disable_self");
			await this.requireAnotherActiveOwner(tenant, user);
		}
		const status = input.status === "disabled" ? "disabled" : user.passwordHash ? "active" : "invited";
		if (status !== user.status) {
			await this.repositories.users.update({ ...user, status });
			if (status === "disabled") {
				await this.repositories.sessions.deleteByUser(user.id);
				await this.repositories.invitations.markAllUsedByUser(user.id, this.clock.now().toISOString());
			}
			await this.record(current, tenant, user, status === "disabled" ? "user.disabled" : "user.enabled");
		}
		return { id: user.id, status };
	}

	async updateRoles(current: CurrentUser, tenant: Tenant, userId: string, input: Input) {
		const user = await this.requireManageableUser(current, tenant, userId);
		const roleIds = requireIdList(input.roleIds);
		const nextRoles = await this.requireValidRoles(current, tenant, user.roleIds, roleIds);
		if (!nextRoles.some((role) => role.isOwner)) await this.requireAnotherActiveOwner(tenant, user);
		await this.repositories.users.replaceAssignments(user.id, { ...user, roleIds });
		await this.record(current, tenant, user, "user.roles_changed");
		return { id: user.id, roleIds };
	}

	async updateOrganizations(current: CurrentUser, tenant: Tenant, userId: string, input: Input) {
		const user = await this.requireManageableUser(current, tenant, userId);
		const organizationIds = requireIdList(input.organizationIds);
		const viewableOrganizationIds = requireIdList(input.viewableOrganizationIds);
		await this.requireValidOrganizations(current, tenant, user.organizationIds, organizationIds);
		await this.requireValidOrganizations(current, tenant, user.viewableOrganizationIds, viewableOrganizationIds);
		await this.repositories.users.replaceAssignments(user.id, { roleIds: user.roleIds, organizationIds, viewableOrganizationIds });
		await this.record(current, tenant, user, "user.organizations_changed");
		return { id: user.id, organizationIds, viewableOrganizationIds };
	}

	async requireManageableUser(current: CurrentUser, tenant: Tenant, userId: string) {
		requirePermission(current, tenant, "member.manage");
		const user = await this.repositories.users.findById(userId);
		if (!user || user.tenantId !== tenant.id) throw new DomainError("not_found");
		if (!isWithinScope(current.actor, tenant.id, user.organizationIds) && user.id !== current.user.id) throw new DomainError("forbidden");
		requireGrantableRoles(current.actor, tenant.id, await this.repositories.roles.listByIds(user.roleIds));
		return user;
	}

	async requireAnotherActiveOwner(tenant: Tenant, user: UserWithAssignments) {
		const ownerRoleIds = (await this.repositories.roles.listByTenant(tenant.id)).filter((role) => role.isOwner).map((role) => role.id);
		const isActiveOwner = (candidate: UserWithAssignments) => candidate.status === "active" && candidate.roleIds.some((id) => ownerRoleIds.includes(id));
		if (!isActiveOwner(user)) return;
		const others = (await this.repositories.users.listByTenant(tenant.id)).filter((candidate) => candidate.id !== user.id);
		if (!others.some(isActiveOwner)) throw new DomainError("last_owner");
	}

	private async requireValidRoles(current: CurrentUser, tenant: Tenant, previousIds: string[], nextIds: string[]) {
		const roles = await this.repositories.roles.listByTenant(tenant.id);
		const next = roles.filter((role) => nextIds.includes(role.id));
		if (next.length !== nextIds.length) throw new DomainError("invalid_input");
		const changed = roles.filter((role) => previousIds.includes(role.id) !== nextIds.includes(role.id));
		requireGrantableRoles(current.actor, tenant.id, changed);
		return next;
	}

	private async requireValidOrganizations(current: CurrentUser, tenant: Tenant, previousIds: string[], nextIds: string[]) {
		const known = (await this.repositories.organizations.listByTenant(tenant.id)).map((organization) => organization.id);
		if (!nextIds.every((id) => known.includes(id))) throw new DomainError("invalid_input");
		requireAssignableOrganizations(current.actor, previousIds, nextIds);
	}

	private async insertInvited(current: CurrentUser, tenant: Tenant, name: string, email: string, assignments: UserAssignments) {
		if (await this.repositories.users.findByEmail(email)) throw new DomainError("email_taken");
		const user = newInvitedUser(tenant.id, name, email, this.clock);
		const { invitation, response } = await prepareInvitation(tenant.id, user.id, current.user.id, this.clock);
		await this.repositories.users.insert(user, assignments);
		await this.repositories.invitations.insert(invitation);
		await this.record(current, tenant, user, "user.created");
		return { user: { id: user.id, name, email, status: user.status }, ...response };
	}

	private async toResponses(tenant: Tenant, users: UserWithAssignments[]): Promise<UserResponse[]> {
		const roles = await this.repositories.roles.listByTenant(tenant.id);
		const organizations = await this.repositories.organizations.listByTenant(tenant.id);
		const named = (ids: string[]) => organizations.filter(({ id }) => ids.includes(id)).map(({ id, name }) => ({ id, name }));
		return users.map((user) => ({
			id: user.id,
			name: user.name,
			email: user.email,
			status: user.status,
			tenantName: tenant.name,
			roles: roles.filter((role) => user.roleIds.includes(role.id)).map(({ id, name, isOwner }) => ({ id, name, isOwner })),
			organizations: named(user.organizationIds),
			viewableOrganizations: named(user.viewableOrganizationIds),
		}));
	}

	private record(current: CurrentUser, tenant: Tenant, user: User, action: AuditAction) {
		return recordAuditLog(
			this.repositories.auditLogs,
			{
				tenantId: tenant.id,
				actorUserId: current.user.id,
				action,
				targetType: "user",
				targetId: user.id,
				targetLabel: user.name,
			},
			this.clock,
		);
	}
}

export const newInvitedUser = (tenantId: string, name: string, email: string, clock: Clock): User => ({
	id: crypto.randomUUID(),
	tenantId,
	name,
	email,
	passwordHash: null,
	isSuperAdmin: false,
	status: "invited",
	consentedAt: null,
	createdAt: clock.now().toISOString(),
});
