import type { Organization } from "../entity/Organization";
import type { Tenant } from "../entity/Tenant";
import { wouldCreateOrganizationCycle } from "../policy/organizationPolicy";
import { isUnrestricted, isWithinScope, recordAuditLog, requirePermission } from "./accessControl";
import type { Clock } from "./adapter-interface/Clock";
import type { Repositories } from "./adapter-interface/Repositories";
import type { CurrentUser } from "./CurrentUser";
import { DomainError } from "./DomainError";
import { type Input, requireText } from "./input";
import type { OrganizationResponse } from "./output";

export class OrganizationUseCase {
	constructor(
		private readonly repositories: Repositories,
		private readonly clock: Clock,
	) {}

	async list(current: CurrentUser, tenant: Tenant): Promise<OrganizationResponse[]> {
		requirePermission(current, tenant, "member.manage");
		const users = await this.repositories.users.listByTenant(tenant.id);
		const organizations = await this.repositories.organizations.listByTenant(tenant.id);
		return organizations
			.filter((organization) => isWithinScope(current.actor, tenant.id, [organization.id]))
			.map(({ id, name, parentOrganizationId }) => ({
				id,
				name,
				parentOrganizationId,
				memberCount: users.filter((user) => user.organizationIds.includes(id)).length,
			}));
	}

	async create(current: CurrentUser, tenant: Tenant, input: Input) {
		requirePermission(current, tenant, "member.manage");
		const organizations = await this.repositories.organizations.listByTenant(tenant.id);
		const organization: Organization = {
			id: crypto.randomUUID(),
			tenantId: tenant.id,
			name: requireText(input.name),
			parentOrganizationId: this.requireParent(current, tenant, organizations, input.parentOrganizationId),
			createdAt: this.clock.now().toISOString(),
		};
		await this.save(current, organizations, organization, "organization.created");
		return { id: organization.id, name: organization.name, parentOrganizationId: organization.parentOrganizationId };
	}

	async update(current: CurrentUser, tenant: Tenant, organizationId: string, input: Input) {
		requirePermission(current, tenant, "member.manage");
		const organizations = await this.repositories.organizations.listByTenant(tenant.id);
		const organization = organizations.find((candidate) => candidate.id === organizationId);
		if (!organization) throw new DomainError("not_found");
		if (!isWithinScope(current.actor, tenant.id, [organization.id])) throw new DomainError("forbidden");
		const requestedParent = typeof input.parentOrganizationId === "string" && input.parentOrganizationId ? input.parentOrganizationId : null;
		const parentOrganizationId =
			requestedParent === organization.parentOrganizationId
				? organization.parentOrganizationId
				: this.requireParent(current, tenant, organizations, requestedParent);
		if (wouldCreateOrganizationCycle(organization.id, parentOrganizationId, organizations)) throw new DomainError("organization_cycle");
		const next = { ...organization, name: requireText(input.name), parentOrganizationId };
		await this.save(current, organizations, next, "organization.updated");
		return { id: next.id, name: next.name, parentOrganizationId };
	}

	async delete(current: CurrentUser, tenant: Tenant, organizationId: string) {
		requirePermission(current, tenant, "member.manage");
		const organizations = await this.repositories.organizations.listByTenant(tenant.id);
		const organization = organizations.find((candidate) => candidate.id === organizationId);
		if (!organization) return;
		if (!isWithinScope(current.actor, tenant.id, [organization.id])) throw new DomainError("forbidden");
		if (organizations.some((candidate) => candidate.parentOrganizationId === organization.id)) throw new DomainError("has_children");
		const users = await this.repositories.users.listByTenant(tenant.id);
		if (!isUnrestricted(current.actor) && users.some((user) => user.organizationIds.includes(organization.id) && user.organizationIds.length === 1))
			throw new DomainError("permission_not_held");
		await this.repositories.organizations.delete(organization.id);
		await this.record(current, organization, "organization.deleted");
	}

	private requireParent(current: CurrentUser, tenant: Tenant, organizations: Organization[], value: unknown) {
		const parentId = typeof value === "string" && value ? value : null;
		if (parentId === null) {
			if (!isUnrestricted(current.actor)) throw new DomainError("permission_not_held");
			return null;
		}
		if (!organizations.some((organization) => organization.id === parentId)) throw new DomainError("invalid_input");
		if (!isWithinScope(current.actor, tenant.id, [parentId])) throw new DomainError("permission_not_held");
		return parentId;
	}

	private async save(current: CurrentUser, organizations: Organization[], organization: Organization, action: "organization.created" | "organization.updated") {
		if (organizations.some((other) => other.name === organization.name && other.id !== organization.id)) throw new DomainError("name_taken");
		await this.repositories.organizations.save([organization]);
		await this.record(current, organization, action);
	}

	private record(current: CurrentUser, organization: Organization, action: "organization.created" | "organization.updated" | "organization.deleted") {
		return recordAuditLog(
			this.repositories.auditLogs,
			{
				tenantId: organization.tenantId,
				actorUserId: current.user.id,
				action,
				targetType: "organization",
				targetId: organization.id,
				targetLabel: organization.name,
			},
			this.clock,
		);
	}
}
