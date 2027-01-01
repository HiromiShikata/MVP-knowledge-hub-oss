import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { D1TenantDataRepository } from "./D1TenantDataRepository";
import { seededRowCounts, seedTenant } from "./tenantDataSeed.testSupport";

const dayMilliseconds = 24 * 60 * 60 * 1000;
const daysAgo = (days: number) => new Date(Date.now() - days * dayMilliseconds).toISOString();
const repository = new D1TenantDataRepository(env.DB);

const rowCount = async (table: string, tenantId: string) => {
	const scope: Record<string, string> = {
		tenants: "id = ?",
		users: "tenant_id = ?",
		roles: "tenant_id = ?",
		organizations: "tenant_id = ?",
		role_permissions: "role_id IN (SELECT id FROM roles WHERE tenant_id = ?)",
		user_roles: "user_id IN (SELECT id FROM users WHERE tenant_id = ?)",
		user_organizations: "user_id IN (SELECT id FROM users WHERE tenant_id = ?)",
		user_viewable_organizations: "user_id IN (SELECT id FROM users WHERE tenant_id = ?)",
		sessions: "user_id IN (SELECT id FROM users WHERE tenant_id = ?)",
		knowledge_document_search: "version_id IN (SELECT id FROM knowledge_document_versions WHERE tenant_id = ?)",
		user_two_factors: "user_id IN (SELECT id FROM users WHERE tenant_id = ?)",
		user_backup_codes: "user_id IN (SELECT id FROM users WHERE tenant_id = ?)",
		second_factor_challenges: "user_id IN (SELECT id FROM users WHERE tenant_id = ?)",
	};
	const where = scope[table] ?? "tenant_id = ?";
	const row = await env.DB.prepare(`SELECT COUNT(*) AS count FROM ${table} WHERE ${where}`).bind(tenantId).first<{ count: number }>();
	return row?.count ?? 0;
};
const countsOf = async (tenantId: string) => {
	const tables = Object.keys(seededRowCounts(true));
	return Object.fromEntries(await Promise.all(tables.map(async (table) => [table, await rowCount(table, tenantId)])));
};

describe("D1TenantDataRepository", () => {
	it("deletes every row of the tenant, keeps the other tenants, and records the counts outside the tenant tables", async () => {
		await seedTenant(env.DB, "tenant-del-a", { status: "ended", endedAt: daysAgo(100) });
		await seedTenant(env.DB, "tenant-del-b", { status: "active", endedAt: null });
		const before = await countsOf("tenant-del-b");

		const deletedAt = new Date().toISOString();
		const counts = (await repository.deleteTenantData("tenant-del-a", deletedAt)) ?? {};

		expect(counts).toEqual(seededRowCounts(true));
		expect(await countsOf("tenant-del-a")).toEqual(Object.fromEntries(Object.keys(counts).map((table) => [table, 0])));
		expect(await countsOf("tenant-del-b")).toEqual(before);
		const searchHits = await env.DB.prepare("SELECT version_id FROM knowledge_document_search WHERE knowledge_document_search MATCH ?")
			.bind('"searchable-body-tenant-del-b"')
			.all<{ version_id: string }>();
		expect(searchHits.results.map((row) => row.version_id)).toEqual(["tenant-del-b-version"]);
		const record = await env.DB.prepare("SELECT tenant_id, deleted_at, counts_json, notified_at FROM tenant_data_deletions WHERE tenant_id = ?")
			.bind("tenant-del-a")
			.first<{ tenant_id: string; deleted_at: string; counts_json: string; notified_at: string | null }>();
		expect(record).toMatchObject({ tenant_id: "tenant-del-a", deleted_at: deletedAt, notified_at: null });
		expect(JSON.parse(record?.counts_json ?? "{}")).toEqual(seededRowCounts(true));
	});

	it("rolls back every deletion of the tenant when a statement fails midway, and completes on the next run", async () => {
		await seedTenant(env.DB, "tenant-rollback", { status: "ended", endedAt: daysAgo(100) });
		const before = await countsOf("tenant-rollback");
		await env.DB.exec(
			"CREATE TRIGGER fail_tenant_delete BEFORE DELETE ON tenants BEGIN SELECT RAISE(ABORT, 'simulated failure before the tenant row is removed'); END;",
		);

		await expect(repository.deleteTenantData("tenant-rollback", new Date().toISOString())).rejects.toThrow();
		expect(await countsOf("tenant-rollback")).toEqual(before);
		expect(
			await env.DB.prepare("SELECT COUNT(*) AS count FROM tenant_data_deletions WHERE tenant_id = ?").bind("tenant-rollback").first<{ count: number }>(),
		).toEqual({ count: 0 });

		await env.DB.exec("DROP TRIGGER fail_tenant_delete");
		await repository.deleteTenantData("tenant-rollback", new Date().toISOString());
		expect(await countsOf("tenant-rollback")).toEqual(Object.fromEntries(Object.keys(before).map((table) => [table, 0])));
	});

	it("deletes nothing when the tenant got a live subscription after it was listed as due", async () => {
		await seedTenant(env.DB, "tenant-late-live", { status: "ended", endedAt: daysAgo(100) });
		await env.DB.prepare(
			"INSERT INTO subscriptions (stripe_subscription_id,tenant_id,plan_id,stripe_customer_id,status,cancel_at_period_end,current_period_end,ended_at,last_event_created,created_at,updated_at) VALUES (?,?,?,?,'active',0,?,NULL,0,?,?)",
		)
			.bind(
				"sub_tenant-late-live_active",
				"tenant-late-live",
				"plan-test",
				"cus_tenant-late-live",
				"2099-01-01T00:00:00.000Z",
				"2026-12-01T00:00:00.000Z",
				"2026-12-01T00:00:00.000Z",
			)
			.run();
		const before = await countsOf("tenant-late-live");

		expect(await repository.deleteTenantData("tenant-late-live", new Date().toISOString())).toBeNull();

		expect(await countsOf("tenant-late-live")).toEqual(before);
		expect(
			await env.DB.prepare("SELECT COUNT(*) AS count FROM tenant_data_deletions WHERE tenant_id = ?").bind("tenant-late-live").first<{ count: number }>(),
		).toEqual({ count: 0 });
	});

	it("lists each tenant's latest ended period and whether a live contract exists", async () => {
		await seedTenant(env.DB, "tenant-state-ended", { status: "ended", endedAt: "2026-01-02T00:00:00.000Z" });
		await seedTenant(env.DB, "tenant-state-live", { status: "active", endedAt: null });
		const states = await repository.listContractStates();
		expect(states).toEqual(
			expect.arrayContaining([
				{ tenantId: "tenant-state-ended", latestEndedAt: "2026-01-02T00:00:00.000Z", hasLiveSubscription: false },
				{ tenantId: "tenant-state-live", latestEndedAt: null, hasLiveSubscription: true },
			]),
		);
	});

	it("lists undelivered deletion notices until each is marked delivered", async () => {
		const deletedAt = "2026-12-01T00:00:00.000Z";
		await env.DB.prepare("INSERT INTO tenant_data_deletions (tenant_id,deleted_at,counts_json,notified_at) VALUES (?,?,?,NULL)")
			.bind("tenant-notice", deletedAt, '{"users":2}')
			.run();
		expect(await repository.listUndeliveredDeletions()).toEqual(expect.arrayContaining([{ tenantId: "tenant-notice", deletedAt, counts: { users: 2 } }]));
		await repository.markDeletionDelivered("tenant-notice", "2026-12-02T00:00:00.000Z");
		expect((await repository.listUndeliveredDeletions()).map((record) => record.tenantId)).not.toContain("tenant-notice");
	});
});
