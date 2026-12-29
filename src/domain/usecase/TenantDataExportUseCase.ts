import type { Tenant } from "../entity/Tenant";
import type { ExportedTablePolicy } from "../policy/tenantDataPolicy";
import { exportedTablePolicies } from "../policy/tenantDataPolicy";
import { recordAuditLog } from "./accessControl";
import type { AuditLogRepository } from "./adapter-interface/AuditLogRepository";
import type { Clock } from "./adapter-interface/Clock";
import type { TenantDataRepository, TenantExportRecord } from "./adapter-interface/TenantDataRepository";
import type { CurrentUser } from "./CurrentUser";
import { DomainError } from "./DomainError";

export type TenantExportPart = { fileName: string; records: readonly TenantExportRecord[]; endOfFile: boolean };

export const exportPageSize = 500;

const requireTenantOwner = (current: CurrentUser, tenant: Tenant) => {
	if (current.actor.tenantId !== tenant.id || !current.actor.roles.some((role) => role.isOwner)) throw new DomainError("forbidden");
};

export class TenantDataExportUseCase {
	constructor(
		private readonly repository: TenantDataRepository,
		private readonly auditLogs: AuditLogRepository,
		private readonly clock: Clock,
		private readonly pageSize: number = exportPageSize,
	) {}

	async start(current: CurrentUser, tenant: Tenant): Promise<AsyncGenerator<TenantExportPart>> {
		requireTenantOwner(current, tenant);
		await recordAuditLog(
			this.auditLogs,
			{
				tenantId: tenant.id,
				actorUserId: current.user.id,
				action: "tenant.data_exported",
				targetType: "tenant",
				targetId: tenant.id,
				targetLabel: tenant.name,
			},
			this.clock,
		);
		return this.parts(tenant.id);
	}

	private async *parts(tenantId: string): AsyncGenerator<TenantExportPart> {
		const exportedAt = this.clock.now().toISOString();
		const counts: Record<string, number> = {};
		for (const policy of exportedTablePolicies) {
			counts[policy.table] = yield* this.tablePart(tenantId, policy);
		}
		yield { fileName: "manifest.jsonl", records: [{ tenantId, exportedAt, tables: counts }], endOfFile: true };
	}

	private async *tablePart(tenantId: string, policy: ExportedTablePolicy): AsyncGenerator<TenantExportPart, number> {
		let afterRowid = 0;
		let count = 0;
		for (;;) {
			const page = await this.repository.readExportPage(tenantId, policy, afterRowid, this.pageSize);
			count += page.length;
			const endOfFile = page.length < this.pageSize;
			yield { fileName: `${policy.table}.jsonl`, records: page.map((row) => row.record), endOfFile };
			if (endOfFile) return count;
			afterRowid = page[page.length - 1].rowid;
		}
	}
}
