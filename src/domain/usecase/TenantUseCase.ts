import type { Tenant } from "../entity/Tenant";
import { recordAuditLog, requirePermission, requireSuperAdmin } from "./accessControl";
import type { Clock } from "./adapter-interface/Clock";
import type { Repositories } from "./adapter-interface/Repositories";
import type { TenantWithMembership } from "./adapter-interface/TenantRepository";
import type { CurrentUser } from "./CurrentUser";
import { DomainError } from "./DomainError";
import { type Input, optionalEmail, optionalHttpUrl, requireText } from "./input";
import type { AuditLogResponse, PagedResponse, SettingsResponse, SummaryResponse, TenantResponse } from "./output";

const toResponse = ({ notificationEmail: _notificationEmail, ...tenant }: TenantWithMembership): TenantResponse => tenant;

export class TenantUseCase {
	constructor(
		private readonly repositories: Repositories,
		private readonly clock: Clock,
	) {}

	async resolveForMember(current: CurrentUser, idOrSlug: string): Promise<Tenant> {
		const tenant = await this.repositories.tenants.findByIdOrSlug(idOrSlug);
		if (!tenant || (!current.actor.isSuperAdmin && tenant.id !== current.actor.tenantId)) throw new DomainError("forbidden");
		return tenant;
	}

	async list(current: CurrentUser): Promise<TenantResponse[]> {
		requireSuperAdmin(current);
		return (await this.repositories.tenants.listWithMembership()).map(toResponse);
	}

	async get(current: CurrentUser, tenant: Tenant): Promise<TenantResponse> {
		const found = (await this.list(current)).find((candidate) => candidate.id === tenant.id);
		if (!found) throw new DomainError("not_found");
		return found;
	}

	async create(current: CurrentUser, input: Input): Promise<TenantResponse> {
		requireSuperAdmin(current);
		const slug = requireText(input.slug);
		if (!/^[a-z0-9][a-z0-9-]*$/.test(slug)) throw new DomainError("invalid_input");
		const createdAt = this.clock.now().toISOString();
		const tenant: Tenant = {
			id: crypto.randomUUID(),
			slug,
			name: requireText(input.name),
			websiteUrl: optionalHttpUrl(input.websiteUrl),
			status: "active",
			notificationEmail: null,
			createdAt,
		};
		if (await this.repositories.tenants.findByIdOrSlug(slug)) throw new DomainError("slug_taken");
		await this.repositories.tenants.insert(tenant, { id: crypto.randomUUID(), tenantId: tenant.id, name: "Owner", isOwner: true, createdAt });
		await this.record(current, tenant, "tenant.created");
		return this.get(current, tenant);
	}

	async updateStatus(current: CurrentUser, tenant: Tenant, input: Input): Promise<TenantResponse> {
		requireSuperAdmin(current);
		const status = input.status;
		if (status !== "active" && status !== "suspended") throw new DomainError("invalid_input");
		if (status !== tenant.status) {
			await this.repositories.tenants.update({ ...tenant, status });
			await this.record(current, tenant, status === "suspended" ? "tenant.suspended" : "tenant.resumed");
		}
		return this.get(current, tenant);
	}

	getSettings(current: CurrentUser, tenant: Tenant): SettingsResponse {
		requirePermission(current, tenant, "setting.manage");
		return { name: tenant.name, notificationEmail: tenant.notificationEmail };
	}

	async updateSettings(current: CurrentUser, tenant: Tenant, input: Input): Promise<SettingsResponse> {
		requirePermission(current, tenant, "setting.manage");
		const settings = { name: requireText(input.name), notificationEmail: optionalEmail(input.notificationEmail) };
		await this.repositories.tenants.update({ ...tenant, ...settings });
		await this.record(current, { ...tenant, ...settings }, "setting.updated");
		return settings;
	}

	async listAuditLogs(current: CurrentUser, tenant: Tenant, limit: number, offset: number): Promise<PagedResponse<AuditLogResponse>> {
		requirePermission(current, tenant, "auditLog.read");
		const page = await this.repositories.auditLogs.listByTenant(tenant.id, limit, offset);
		return {
			total: page.total,
			items: page.items.map(({ id, createdAt, actorName, action, targetType, targetLabel }) => ({
				id,
				createdAt,
				actorName,
				action,
				targetType,
				targetLabel,
			})),
		};
	}

	async summary(tenant: Tenant): Promise<SummaryResponse> {
		const users = await this.repositories.users.listByTenant(tenant.id);
		return {
			activeUserCount: users.filter((user) => user.status === "active").length,
			invitedUserCount: users.filter((user) => user.status === "invited").length,
			roleCount: (await this.repositories.roles.listByTenant(tenant.id)).length,
		};
	}

	private record(current: CurrentUser, tenant: Tenant, action: "tenant.created" | "tenant.suspended" | "tenant.resumed" | "setting.updated") {
		return recordAuditLog(
			this.repositories.auditLogs,
			{
				tenantId: tenant.id,
				actorUserId: current.user.id,
				action,
				targetType: "tenant",
				targetId: tenant.id,
				targetLabel: tenant.name,
			},
			this.clock,
		);
	}
}
