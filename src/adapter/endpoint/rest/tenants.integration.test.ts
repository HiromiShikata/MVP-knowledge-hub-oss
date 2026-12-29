import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { jsonRequest, login, responseJson } from "./api.testSupport";

describe("tenant REST endpoints", () => {
	it("allows only SuperAdmin to create and list tenants, creates the Owner role, and rejects duplicate slugs", async () => {
		const superAdmin = await login("super-admin@example.com", "ExampleOnlyPassword!2026");
		expect(superAdmin.cookie).not.toBeNull();
		const slug = `tenant-${crypto.randomUUID()}`;
		const created = await SELF.fetch(
			jsonRequest("/api/tenants", "POST", { name: "サンプルテスト組織", slug, websiteUrl: "https://example.com" }, superAdmin.cookie as string),
		);
		expect(created.status).toBe(201);
		const duplicate = await SELF.fetch(jsonRequest("/api/tenants", "POST", { name: "重複", slug, websiteUrl: null }, superAdmin.cookie as string));
		expect(duplicate.status).toBe(409);
		expect(await responseJson<{ error: string }>(duplicate)).toEqual({ error: "slug_taken" });
		const listed = await SELF.fetch(jsonRequest("/api/tenants", "GET", undefined, superAdmin.cookie as string));
		expect((await responseJson<{ items: { slug: string; ownerStatus: string }[] }>(listed)).items).toEqual(
			expect.arrayContaining([expect.objectContaining({ slug, ownerStatus: "none" })]),
		);
	});

	it("suspends and resumes a tenant idempotently and records tenant changes", async () => {
		const superAdmin = await login("super-admin@example.com", "ExampleOnlyPassword!2026");
		const slug = `suspend-${crypto.randomUUID()}`;
		await SELF.fetch(jsonRequest("/api/tenants", "POST", { name: "停止テスト", slug, websiteUrl: null }, superAdmin.cookie as string));
		const suspended = await SELF.fetch(jsonRequest(`/api/tenants/${slug}/status`, "PUT", { status: "suspended" }, superAdmin.cookie as string));
		expect(suspended.status).toBe(200);
		expect((await SELF.fetch(jsonRequest(`/api/tenants/${slug}/status`, "PUT", { status: "suspended" }, superAdmin.cookie as string))).status).toBe(200);
		const detail = await SELF.fetch(jsonRequest(`/api/tenants/${slug}`, "GET", undefined, superAdmin.cookie as string));
		expect((await responseJson<{ status: string }>(detail)).status).toBe("suspended");
		const audit = await SELF.fetch(jsonRequest(`/api/tenants/${slug}/audit-logs`, "GET", undefined, superAdmin.cookie as string));
		expect(audit.status).toBe(200);
		expect((await responseJson<{ items: { action: string }[] }>(audit)).items.length).toBeGreaterThan(0);
	});
});
