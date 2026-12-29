import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { jsonRequest, login, responseJson } from "./api.testSupport";

describe("settings and audit REST endpoints", () => {
	it("reads and updates settings and returns newest audit entries", async () => {
		const owner = await login("owner@example.com", "ExampleOnlyPassword!2026");
		const before = await SELF.fetch(jsonRequest("/api/tenants/tenant-example/settings", "GET", undefined, owner.cookie as string));
		expect(before.status).toBe(200);
		const saved = await SELF.fetch(
			jsonRequest("/api/tenants/tenant-example/settings", "PUT", { name: "サンプル株式会社", notificationEmail: "notify@example.com" }, owner.cookie as string),
		);
		expect(saved.status).toBe(200);
		expect((await responseJson<{ name: string; notificationEmail: string }>(saved)).notificationEmail).toBe("notify@example.com");
		const audit = await SELF.fetch(jsonRequest("/api/tenants/tenant-example/audit-logs", "GET", undefined, owner.cookie as string));
		expect(audit.status).toBe(200);
		const entries = await responseJson<{ items: { actorName: string; action: string; targetType: string; targetLabel: string; createdAt: string }[] }>(audit);
		expect(entries.items).toEqual(
			expect.arrayContaining([
				expect.objectContaining({
					targetType: expect.any(String),
					targetLabel: expect.any(String),
					actorName: expect.any(String),
					action: expect.any(String),
					createdAt: expect.any(String),
				}),
			]),
		);
	});
});
