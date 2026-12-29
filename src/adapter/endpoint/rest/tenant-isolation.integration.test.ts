import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { jsonRequest, login } from "./api.testSupport";

const password = "ExampleOnlyPassword!2026";

describe("tenant isolation REST endpoints", () => {
	it("denies an Owner of tenant A every tenant-scoped path of tenant B", async () => {
		const superAdmin = await login("super-admin@example.com", password);
		const slugB = `isolation-${crypto.randomUUID()}`;
		const created = await SELF.fetch(
			jsonRequest("/api/tenants", "POST", { name: "分離テスト組織", slug: slugB, websiteUrl: null }, superAdmin.cookie as string),
		);
		expect(created.status).toBe(201);
		const ownerOfA = await login("owner@example.com", password);
		const paths = [`/api/tenants/${slugB}/users`, `/api/tenants/${slugB}/settings`, `/api/tenants/${slugB}/audit-logs`];
		const results: { path: string; status: number }[] = [];
		for (const path of paths) {
			const response = await SELF.fetch(jsonRequest(path, "GET", undefined, ownerOfA.cookie as string));
			results.push({ path, status: response.status });
		}
		expect(results).toEqual(paths.map((path) => ({ path, status: 403 })));
	});

	it("still lets an Owner of tenant A read the users of tenant A", async () => {
		const ownerOfA = await login("owner@example.com", password);
		const response = await SELF.fetch(jsonRequest("/api/tenants/tenant-example/users", "GET", undefined, ownerOfA.cookie as string));
		expect(response.status).toBe(200);
	});

	it("denies the tenant list to a user who is not a SuperAdmin", async () => {
		const ownerOfA = await login("owner@example.com", password);
		const response = await SELF.fetch(jsonRequest("/api/tenants", "GET", undefined, ownerOfA.cookie as string));
		expect(response.status).toBe(403);
	});
});
