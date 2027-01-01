import type { ContractState, ExportedTablePolicy, TenantScope } from "../../domain/policy/tenantDataPolicy";
import { tenantDeletionOrder, tenantTablePolicies } from "../../domain/policy/tenantDataPolicy";
import type { DeletionCounts, TenantDataRepository, TenantDeletionRecord, TenantTablePage } from "../../domain/usecase/adapter-interface/TenantDataRepository";

const scopeSql: Record<TenantScope, string> = {
	tenant_row: "id = ?",
	tenant_column: "tenant_id = ?",
	users_of_tenant: "user_id IN (SELECT id FROM users WHERE tenant_id = ?)",
	roles_of_tenant: "role_id IN (SELECT id FROM roles WHERE tenant_id = ?)",
	versions_of_tenant: "version_id IN (SELECT id FROM knowledge_document_versions WHERE tenant_id = ?)",
};

const deletedTables = tenantDeletionOrder.flatMap((table) => {
	const policy = tenantTablePolicies[table];
	return policy.scope === null ? [] : [{ table, scope: policy.scope }];
});

const noLiveSubscriptionSql = "NOT EXISTS (SELECT 1 FROM subscriptions WHERE tenant_id = ? AND status IN ('active', 'payment_failed'))";

const exportPageSize = 500;

export class D1TenantDataRepository implements TenantDataRepository {
	constructor(private readonly database: D1Database) {}

	async readExportPage(tenantId: string, policy: ExportedTablePolicy, afterRowid: number, limit: number): Promise<TenantTablePage> {
		const columns = policy.columns.join(", ");
		const { results } = await this.database
			.prepare(`SELECT rowid AS rowid_, ${columns} FROM ${policy.table} WHERE ${scopeSql[policy.scope]} AND rowid > ? ORDER BY rowid LIMIT ?`)
			.bind(tenantId, afterRowid, Math.min(limit, exportPageSize))
			.all<Record<string, unknown>>();
		return results.map(({ rowid_, ...record }) => ({ rowid: Number(rowid_), record }));
	}

	async listContractStates(): Promise<ContractState[]> {
		const { results } = await this.database
			.prepare(
				`SELECT tenant_id, MAX(CASE WHEN status = 'ended' THEN ended_at END) AS latest_ended_at,
					MAX(CASE WHEN status IN ('active', 'payment_failed') THEN 1 ELSE 0 END) AS has_live
				FROM subscriptions GROUP BY tenant_id`,
			)
			.all<{ tenant_id: string; latest_ended_at: string | null; has_live: number }>();
		return results.map((row) => ({ tenantId: row.tenant_id, latestEndedAt: row.latest_ended_at, hasLiveSubscription: row.has_live === 1 }));
	}

	async deleteTenantData(tenantId: string, deletedAt: string): Promise<DeletionCounts | null> {
		const countSql = deletedTables.map(({ table, scope }) => `'${table}', (SELECT COUNT(*) FROM ${table} WHERE ${scopeSql[scope]})`).join(", ");
		const countBindings = deletedTables.map(() => tenantId);
		const statements = [
			this.database
				.prepare(
					`INSERT INTO tenant_data_deletions (tenant_id, deleted_at, counts_json, notified_at) SELECT ?, ?, json_object(${countSql}), NULL WHERE ${noLiveSubscriptionSql}`,
				)
				.bind(tenantId, deletedAt, ...countBindings, tenantId),
			...deletedTables.map(({ table, scope }) =>
				this.database.prepare(`DELETE FROM ${table} WHERE ${scopeSql[scope]} AND ${noLiveSubscriptionSql}`).bind(tenantId, tenantId),
			),
		];
		await this.database.batch(statements);
		const record = await this.database
			.prepare("SELECT counts_json FROM tenant_data_deletions WHERE tenant_id = ?")
			.bind(tenantId)
			.first<{ counts_json: string }>();
		return record ? (JSON.parse(record.counts_json) as DeletionCounts) : null;
	}

	async listUndeliveredDeletions(): Promise<TenantDeletionRecord[]> {
		const { results } = await this.database
			.prepare("SELECT tenant_id, deleted_at, counts_json FROM tenant_data_deletions WHERE notified_at IS NULL ORDER BY deleted_at")
			.all<{ tenant_id: string; deleted_at: string; counts_json: string }>();
		return results.map((row) => ({ tenantId: row.tenant_id, deletedAt: row.deleted_at, counts: JSON.parse(row.counts_json) as DeletionCounts }));
	}

	async markDeletionDelivered(tenantId: string, deliveredAt: string): Promise<void> {
		await this.database.prepare("UPDATE tenant_data_deletions SET notified_at = ? WHERE tenant_id = ?").bind(deliveredAt, tenantId).run();
	}
}
