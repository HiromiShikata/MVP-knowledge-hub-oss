import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { hashPassword } from "../../../domain/password/passwordHash";
import { jsonRequest, login, responseJson } from "./api.testSupport";

const password = "ExampleOnlyPassword!2026";
const createdAt = "2026-12-26T00:00:00.000Z";
const periodEndIso = new Date(Date.now() + 15 * 24 * 60 * 60 * 1000).toISOString();
const quotaTenant = "/api/tenants/tenant-quota";
const cappedTenant = "/api/tenants/tenant-capped";
const freeTenant = "/api/tenants/tenant-free";
const gateEnabled = env.PAID_ACCESS_GATE === "enabled";

const seedTenant = async (tenantId: string, slug: string, ownerEmail: string, subscriptionId: string | null) => {
	const passwordHash = await hashPassword(password);
	const statements = [
		env.DB.prepare("INSERT OR IGNORE INTO tenants VALUES (?,?,?,NULL,'active',NULL,?)").bind(tenantId, slug, `サンプル株式会社 ${slug}`, createdAt),
		env.DB.prepare("INSERT OR IGNORE INTO roles VALUES (?,?,'Owner',1,?)").bind(`${tenantId}-owner-role`, tenantId, createdAt),
		env.DB.prepare(
			"INSERT OR IGNORE INTO users (id,tenant_id,name,email,password_hash,is_super_admin,status,consented_at,created_at) VALUES (?,?,?,?,?,0,'active',?,?)",
		).bind(`${tenantId}-owner`, tenantId, "サンプル 所有者", ownerEmail, passwordHash, createdAt, createdAt),
		env.DB.prepare("INSERT OR IGNORE INTO user_roles (user_id,role_id) VALUES (?,?)").bind(`${tenantId}-owner`, `${tenantId}-owner-role`),
	];
	if (subscriptionId !== null)
		statements.push(
			env.DB.prepare("INSERT OR IGNORE INTO subscriptions VALUES (?,?,'plan-quota-one',?,'active',0,?,NULL,0,?,?)").bind(
				subscriptionId,
				tenantId,
				`cus_${tenantId}`,
				periodEndIso,
				createdAt,
				createdAt,
			),
		);
	await env.DB.batch(statements);
};

await env.DB.batch([env.DB.prepare("INSERT OR IGNORE INTO plans VALUES ('plan-quota-one','Quota one',1,'month',1,'price_quota_one')")]);
await seedTenant("tenant-quota", "quota", "quota-owner@example.com", "sub_quota_example");
await seedTenant("tenant-capped", "capped", "capped-owner@example.com", "sub_capped_example");
await seedTenant("tenant-free", "free", "free-owner@example.com", null);

describe.runIf(gateEnabled)("knowledge question quota endpoints with the paid access gate enabled", () => {
	it("reports the quota of a tenant whose live subscription is on a plan limited to one question", async () => {
		const owner = await login("quota-owner@example.com", password);
		const response = await SELF.fetch(jsonRequest(`${quotaTenant}/knowledge-questions/quota`, "GET", undefined, owner.cookie as string));
		expect(response.status).toBe(200);
		expect(await responseJson(response)).toEqual({ limit: 1, used: 0, remaining: 1, resetAt: periodEndIso });
	});

	it("answers 402 to a tenant without a live subscription", async () => {
		const owner = await login("free-owner@example.com", password);
		const response = await SELF.fetch(jsonRequest(`${freeTenant}/knowledge-questions/quota`, "GET", undefined, owner.cookie as string));
		expect(response.status).toBe(402);
	});

	it("answers 429 question_limit_reached once the single question of the period has been used", async () => {
		const owner = await login("capped-owner@example.com", password);
		const cookie = owner.cookie as string;
		const first = await SELF.fetch(
			jsonRequest(`${cappedTenant}/knowledge-questions`, "POST", { question: `zqxv${crypto.randomUUID().replaceAll("-", "")}` }, cookie),
		);
		expect(first.status).toBe(201);
		const refused = await SELF.fetch(
			jsonRequest(`${cappedTenant}/knowledge-questions`, "POST", { question: `zqxv${crypto.randomUUID().replaceAll("-", "")}` }, cookie),
		);
		expect(refused.status).toBe(429);
		expect(await responseJson(refused)).toMatchObject({ error: "question_limit_reached", limit: 1, remaining: 0, resetAt: periodEndIso });
		const quota = await SELF.fetch(jsonRequest(`${cappedTenant}/knowledge-questions/quota`, "GET", undefined, cookie));
		expect(await responseJson(quota)).toEqual({ limit: 1, used: 1, remaining: 0, resetAt: periodEndIso });
	});
});

describe.runIf(!gateEnabled)("knowledge question quota endpoints with the paid access gate disabled", () => {
	it("reports no limit for a tenant without a live subscription", async () => {
		const owner = await login("free-owner@example.com", password);
		const response = await SELF.fetch(jsonRequest(`${freeTenant}/knowledge-questions/quota`, "GET", undefined, owner.cookie as string));
		expect(response.status).toBe(200);
		expect(await responseJson(response)).toEqual({ limit: null, used: 0, remaining: null, resetAt: null });
	});

	it("reports no limit for a tenant whose plan allows one question", async () => {
		const owner = await login("capped-owner@example.com", password);
		const response = await SELF.fetch(jsonRequest(`${cappedTenant}/knowledge-questions/quota`, "GET", undefined, owner.cookie as string));
		expect(response.status).toBe(200);
		expect(await responseJson(response)).toEqual({ limit: null, used: 0, remaining: null, resetAt: null });
	});

	it("answers every question of a tenant whose plan allows one question without refusing any", async () => {
		const owner = await login("capped-owner@example.com", password);
		const cookie = owner.cookie as string;
		const first = await SELF.fetch(
			jsonRequest(`${cappedTenant}/knowledge-questions`, "POST", { question: `zqxv${crypto.randomUUID().replaceAll("-", "")}` }, cookie),
		);
		expect(first.status).toBe(201);
		const second = await SELF.fetch(
			jsonRequest(`${cappedTenant}/knowledge-questions`, "POST", { question: `zqxv${crypto.randomUUID().replaceAll("-", "")}` }, cookie),
		);
		expect(second.status).toBe(201);
	});
});
