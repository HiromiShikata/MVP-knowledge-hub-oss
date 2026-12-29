import { parseCsv } from "../csv/parseCsv";
import type { Organization } from "../entity/Organization";
import type { Tenant } from "../entity/Tenant";
import { wouldCreateOrganizationCycle } from "../policy/organizationPolicy";
import { isUnrestricted, recordAuditLog, requirePermission } from "./accessControl";
import type { Clock } from "./adapter-interface/Clock";
import type { Repositories } from "./adapter-interface/Repositories";
import type { CurrentUser } from "./CurrentUser";
import { DomainError } from "./DomainError";
import type { Input } from "./input";
import type { ImportRowError, OrganizationImportResponse } from "./output";

const headers = ["組織名", "上位組織名"];

export class OrganizationImportUseCase {
	constructor(
		private readonly repositories: Repositories,
		private readonly clock: Clock,
	) {}

	async create(current: CurrentUser, tenant: Tenant, input: Input): Promise<OrganizationImportResponse> {
		requirePermission(current, tenant, "member.manage");
		const document = parseCsv(typeof input.csv === "string" ? input.csv : "");
		if (document.isMalformed || headers.some((header, index) => document.headers[index] !== header))
			throw new DomainError("invalid_csv", [{ line: 1, code: "invalid_header" }]);
		const existing = await this.repositories.organizations.listByTenant(tenant.id);
		const byName = new Map(existing.map((organization) => [organization.name, organization]));
		const errors: ImportRowError[] = [];
		const changes = new Map<string, { line: number; parentName: string; organization: Organization }>();
		for (const { line, cells } of document.rows) {
			const [name = "", parentName = ""] = cells;
			if (!name) errors.push({ line, code: "name_required" });
			else if (changes.has(name)) errors.push({ line, code: "duplicate_row" });
			else {
				const organization = byName.get(name) ?? {
					id: crypto.randomUUID(),
					tenantId: tenant.id,
					name,
					parentOrganizationId: null,
					createdAt: this.clock.now().toISOString(),
				};
				changes.set(name, { line, parentName, organization });
			}
		}
		const next = new Map(existing.map((organization) => [organization.id, organization]));
		for (const { line, parentName, organization } of changes.values()) {
			const parent = parentName ? (changes.get(parentName)?.organization ?? byName.get(parentName)) : null;
			if (parent === undefined) errors.push({ line, code: "unknown_parent" });
			else next.set(organization.id, { ...organization, parentOrganizationId: parent?.id ?? null });
		}
		for (const { line, organization } of changes.values()) {
			const changed = next.get(organization.id) as Organization;
			if (wouldCreateOrganizationCycle(changed.id, changed.parentOrganizationId, [...next.values()])) errors.push({ line, code: "organization_cycle" });
			else if (!this.isAllowed(current, byName.get(organization.name) ?? null, changed)) errors.push({ line, code: "permission_not_held" });
		}
		if (errors.length > 0)
			throw new DomainError(
				"invalid_csv",
				errors.sort((left, right) => left.line - right.line),
			);
		const saved = [...changes.values()].map(({ organization }) => next.get(organization.id) as Organization);
		await this.repositories.organizations.save(saved);
		const updated = saved.filter((organization) => byName.has(organization.name)).length;
		await recordAuditLog(
			this.repositories.auditLogs,
			{
				tenantId: tenant.id,
				actorUserId: current.user.id,
				action: "organization.imported",
				targetType: "organization",
				targetId: tenant.id,
				targetLabel: `${saved.length}件`,
			},
			this.clock,
		);
		return { created: saved.length - updated, updated };
	}

	private isAllowed(current: CurrentUser, previous: Organization | null, next: Organization) {
		if (isUnrestricted(current.actor)) return true;
		const viewable = current.actor.viewableOrganizationIds;
		if (previous && !viewable.includes(previous.id)) return false;
		if (previous && previous.parentOrganizationId === next.parentOrganizationId) return true;
		return next.parentOrganizationId !== null && viewable.includes(next.parentOrganizationId);
	}
}
