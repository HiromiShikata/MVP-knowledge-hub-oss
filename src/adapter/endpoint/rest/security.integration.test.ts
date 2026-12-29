import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { jsonRequest, login } from "./api.testSupport";

describe("credential security", () => {
	it("refuses a login for an account that has no password set", async () => {
		await env.DB.prepare(
			"INSERT OR REPLACE INTO users (id,tenant_id,name,email,password_hash,is_super_admin,status,consented_at,created_at) VALUES ('no-password',NULL,'全体管理者','no-password@example.com',NULL,1,'active',NULL,'2026-12-26T00:00:00.000Z')",
		).run();
		const { response } = await login("no-password@example.com", "ExampleOnlyPassword!2026");
		expect(response.status).toBe(401);
	});

	it("returns 401 for tenant data without a session", async () => {
		const response = await SELF.fetch(jsonRequest("/api/tenants/tenant-example/users"));
		expect(response.status).toBe(401);
	});

	it("rejects a tenant website that is not an http URL", async () => {
		const { cookie } = await login("super-admin@example.com", "ExampleOnlyPassword!2026");
		const response = await SELF.fetch(
			jsonRequest("/api/tenants", "POST", { name: "サンプル", slug: "unsafe-url", websiteUrl: "javascript:alert(1)" }, cookie as string),
		);
		expect(response.status).toBe(400);
	});
});
