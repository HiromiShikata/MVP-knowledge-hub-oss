import { describe, expect, it } from "vitest";
import type { Actor } from "../entity/Actor";
import type { AuditLog } from "../entity/AuditLog";
import type { Tenant } from "../entity/Tenant";
import type { ExportedTablePolicy } from "../policy/tenantDataPolicy";
import { exportedTablePolicies } from "../policy/tenantDataPolicy";
import type { AuditLogRepository, AuditLogWithActor } from "./adapter-interface/AuditLogRepository";
import type { ContractState, DeletionCounts, TenantDataRepository, TenantDeletionRecord, TenantTablePage } from "./adapter-interface/TenantDataRepository";
import type { CurrentUser } from "./CurrentUser";
import { TenantDataExportUseCase, type TenantExportPart } from "./TenantDataExportUseCase";

const tenant: Tenant = {
	id: "tenant-example",
	slug: "example",
	name: "サンプル株式会社",
	websiteUrl: null,
	status: "active",
	notificationEmail: null,
	createdAt: "2026-12-26T00:00:00.000Z",
};
const clock = { now: () => new Date("2026-12-29T01:02:03.000Z") };
const actorOf = (overrides: Partial<Actor>): Actor => ({
	userId: "owner-user",
	tenantId: tenant.id,
	isSuperAdmin: false,
	viewableOrganizationIds: [],
	roles: [{ id: "owner-role", isOwner: true, permissions: [] }],
	...overrides,
});
const currentOf = (actor: Actor): CurrentUser => ({
	user: { id: actor.userId, tenantId: actor.tenantId, name: "全体管理者", email: "owner@example.com", status: "active" } as CurrentUser["user"],
	actor,
	tenant,
});

class FakeTenantDataRepository implements TenantDataRepository {
	readonly rowsByTable = new Map<string, { rowid: number; record: Record<string, unknown> }[]>();
	readonly pageRequests: { table: string; afterRowid: number; limit: number }[] = [];
	async readExportPage(_tenantId: string, policy: ExportedTablePolicy, afterRowid: number, limit: number): Promise<TenantTablePage> {
		this.pageRequests.push({ table: policy.table, afterRowid, limit });
		return (this.rowsByTable.get(policy.table) ?? []).filter((row) => row.rowid > afterRowid).slice(0, limit);
	}
	async listContractStates(): Promise<ContractState[]> {
		return [];
	}
	async deleteTenantData(): Promise<DeletionCounts> {
		return {};
	}
	async listUndeliveredDeletions(): Promise<TenantDeletionRecord[]> {
		return [];
	}
	async markDeletionDelivered(): Promise<void> {}
}

class FakeAuditLogRepository implements AuditLogRepository {
	readonly inserted: AuditLog[] = [];
	async insert(auditLog: AuditLog): Promise<void> {
		this.inserted.push(auditLog);
	}
	async listByTenant(): Promise<{ items: AuditLogWithActor[]; total: number }> {
		return { items: [], total: 0 };
	}
}

const collect = async (parts: AsyncIterable<TenantExportPart>) => {
	const result: TenantExportPart[] = [];
	for await (const part of parts) result.push(part);
	return result;
};

describe("TenantDataExportUseCase", () => {
	it.each([
		{ name: "a member who is not an owner", actor: actorOf({ roles: [{ id: "member-role", isOwner: false, permissions: [] }] }) },
		{ name: "an owner of another tenant", actor: actorOf({ tenantId: "tenant-other" }) },
		{ name: "a super administrator who is not the tenant's owner", actor: actorOf({ isSuperAdmin: true, tenantId: null, roles: [] }) },
	])("refuses the export to $name before reading any row", async ({ actor }) => {
		const repository = new FakeTenantDataRepository();
		const auditLogs = new FakeAuditLogRepository();
		const usecase = new TenantDataExportUseCase(repository, auditLogs, clock);

		await expect(usecase.start(currentOf(actor), tenant)).rejects.toMatchObject({ code: "forbidden" });
		expect(repository.pageRequests).toEqual([]);
		expect(auditLogs.inserted).toEqual([]);
	});

	it("records the export in the audit log before reading, then streams every table and a manifest", async () => {
		const repository = new FakeTenantDataRepository();
		repository.rowsByTable.set("tenants", [{ rowid: 1, record: { id: tenant.id, name: tenant.name } }]);
		const auditLogs = new FakeAuditLogRepository();
		const parts = await new TenantDataExportUseCase(repository, auditLogs, clock).start(currentOf(actorOf({})), tenant);

		expect(auditLogs.inserted).toHaveLength(1);
		expect(auditLogs.inserted[0]).toMatchObject({ tenantId: tenant.id, actorUserId: "owner-user", action: "tenant.data_exported", targetType: "tenant" });
		expect(repository.pageRequests).toEqual([]);

		const written = await collect(parts);
		expect(written.map((part) => part.fileName)).toEqual([...exportedTablePolicies.map((policy) => `${policy.table}.jsonl`), "manifest.jsonl"]);
		expect(written.filter((part) => part.endOfFile).length).toBe(written.length);
		const manifest = written[written.length - 1].records[0];
		expect(manifest).toMatchObject({ tenantId: tenant.id, exportedAt: "2026-12-29T01:02:03.000Z", tables: { tenants: 1, users: 0 } });
	});

	it("reads each table in pages and ends the file only on the last page", async () => {
		const repository = new FakeTenantDataRepository();
		repository.rowsByTable.set(
			"roles",
			[1, 2, 3, 4, 5].map((rowid) => ({ rowid, record: { id: `role-${rowid}` } })),
		);
		const usecase = new TenantDataExportUseCase(repository, new FakeAuditLogRepository(), clock, 2);
		const written = await collect(await usecase.start(currentOf(actorOf({})), tenant));

		const roleParts = written.filter((part) => part.fileName === "roles.jsonl");
		expect(roleParts.map((part) => part.records.length)).toEqual([2, 2, 1]);
		expect(roleParts.map((part) => part.endOfFile)).toEqual([false, false, true]);
		expect(repository.pageRequests.filter((request) => request.table === "roles").map((request) => request.afterRowid)).toEqual([0, 2, 4]);
		expect(repository.pageRequests.every((request) => request.limit === 2)).toBe(true);
	});
});
