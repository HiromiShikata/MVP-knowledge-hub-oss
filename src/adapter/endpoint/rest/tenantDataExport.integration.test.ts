import { env } from "cloudflare:test";
import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { hashPassword } from "../../../domain/password/passwordHash";
import { tenantTablePolicies } from "../../../domain/policy/tenantDataPolicy";
import type { TenantOwnedTable } from "../../../domain/usecase/tenantOwnedTables";
import { examplePassword, seededRowCounts, seedTenant } from "../../repository/tenantDataSeed.testSupport";
import { login, requestAs } from "./api.testSupport";

const gateEnabled = env.PAID_ACCESS_GATE === "enabled";
const contractEndEnabled = env.CONTRACT_END_ENABLED === "true";
const daysAgo = (days: number) => new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();

const exportZip = async (cookie: string, tenantId: string) => {
	const response = await requestAs(`/api/tenants/${tenantId}/data-export`, "GET", undefined, cookie);
	return { response, entries: response.status === 200 ? unzipSync(new Uint8Array(await response.arrayBuffer())) : null };
};
const jsonLines = (entries: Record<string, Uint8Array>, name: string) =>
	strFromU8(entries[name] ?? new Uint8Array())
		.split("\n")
		.filter((line) => line !== "")
		.map((line) => JSON.parse(line) as Record<string, unknown>);

describe.skipIf(!contractEndEnabled)("GET /api/tenants/{tenantId}/data-export", () => {
	it("answers the owner with a ZIP of the tenant's rows, without credentials or other tenants", async () => {
		const owner = await login("owner@example.com", examplePassword);
		expect(owner.cookie).not.toBeNull();
		const { response, entries } = await exportZip(owner.cookie ?? "", "tenant-example");

		expect(response.status).toBe(200);
		expect(response.headers.get("content-type")).toBe("application/zip");
		expect(response.headers.get("content-disposition")).toMatch(/^attachment; filename=".+\.zip"$/);
		expect(entries).not.toBeNull();
		const names = Object.keys(entries ?? {});
		expect(names).not.toContain("sessions.jsonl");
		expect(names).not.toContain("checkout_sessions.jsonl");
		expect(names).not.toContain("password_resets.jsonl");
		expect(names).not.toContain("knowledge_document_search.jsonl");

		const manifest = jsonLines(entries ?? {}, "manifest.jsonl")[0] as { tenantId: string; tables: Record<string, number> };
		expect(manifest.tenantId).toBe("tenant-example");
		const users = jsonLines(entries ?? {}, "users.jsonl");
		expect(users.length).toBe(manifest.tables.users);
		for (const user of users) {
			expect(user).not.toHaveProperty("password_hash");
			expect(user.tenant_id).toBe("tenant-example");
		}
		const invitations = jsonLines(entries ?? {}, "account_invitations.jsonl");
		for (const invitation of invitations) expect(invitation).not.toHaveProperty("token_hash");
		expect(names).toContain("subscriptions.jsonl");
		expect(JSON.stringify(entries ? Object.keys(entries) : [])).not.toContain("tenant-other");
	});

	it("exports every row count the migrated tables hold for the tenant", async () => {
		await seedTenant(env.DB, "tenant-count", { status: "active", endedAt: null });
		const owner = await login("tenant-count-owner@example.com", examplePassword);
		const { entries } = await exportZip(owner.cookie ?? "", "tenant-count");
		const manifest = jsonLines(entries ?? {}, "manifest.jsonl")[0] as { tables: Record<string, number> };

		for (const [table, count] of Object.entries(seededRowCounts(true))) {
			if (!tenantTablePolicies[table as TenantOwnedTable].exported) continue;
			const expected = table === "audit_logs" ? count + 1 : count;
			expect(manifest.tables[table], table).toBe(expected);
			expect(jsonLines(entries ?? {}, `${table}.jsonl`).length, table).toBe(expected);
		}
		const audit = await env.DB.prepare("SELECT action FROM audit_logs WHERE tenant_id = ? AND action = 'tenant.data_exported'").bind("tenant-count").all();
		expect(audit.results.length).toBe(1);
	});

	it("refuses a member who is not an owner, and an owner of another tenant", async () => {
		await seedTenant(env.DB, "tenant-refuse", { status: "active", endedAt: null });
		const passwordHash = await hashPassword(examplePassword);
		await env.DB.batch([
			env.DB.prepare(
				"INSERT INTO users (id,tenant_id,name,email,password_hash,is_super_admin,status,consented_at,created_at) VALUES ('plain-member','tenant-refuse','Plain','plain@example.com',?,0,'active','2026-12-01T00:00:00.000Z','2026-12-01T00:00:00.000Z')",
			).bind(passwordHash),
			env.DB.prepare("INSERT INTO user_roles (user_id,role_id) VALUES ('plain-member','tenant-refuse-member-role')"),
		]);
		const member = await login("plain@example.com", examplePassword);
		expect((await exportZip(member.cookie ?? "", "tenant-refuse")).response.status).toBe(403);

		const owner = await login("tenant-refuse-owner@example.com", examplePassword);
		expect((await exportZip(owner.cookie ?? "", "tenant-example")).response.status).toBe(403);
	});

	it("answers 401 without a session", async () => {
		const response = await requestAs("/api/tenants/tenant-example/data-export", "GET", undefined, "session=none");
		expect(response.status).toBe(401);
	});

	it("lets a tenant whose contract has ended or never started export its data", async () => {
		await seedTenant(env.DB, "tenant-ended-export", { status: "ended", endedAt: daysAgo(10) }, { ownerEmail: "ended-export-owner@example.com" });
		await seedTenant(env.DB, "tenant-unpaid-export", null, { ownerEmail: "unpaid-export-owner@example.com" });
		const ended = await login("ended-export-owner@example.com", examplePassword);
		const unpaid = await login("unpaid-export-owner@example.com", examplePassword);

		expect((await exportZip(ended.cookie ?? "", "tenant-ended-export")).response.status).toBe(200);
		expect((await exportZip(unpaid.cookie ?? "", "tenant-unpaid-export")).response.status).toBe(200);
		expect((await requestAs("/api/users", "GET", undefined, unpaid.cookie ?? "")).status).toBe(gateEnabled ? 402 : 200);
	});
});

describe.skipIf(contractEndEnabled)("GET /api/tenants/{tenantId}/data-export while contract end is disabled", () => {
	it("answers the owner 404 and writes no export", async () => {
		const owner = await login("owner@example.com", examplePassword);
		const { response, entries } = await exportZip(owner.cookie ?? "", "tenant-example");

		expect(response.status).toBe(404);
		expect(entries).toBeNull();
	});
});
