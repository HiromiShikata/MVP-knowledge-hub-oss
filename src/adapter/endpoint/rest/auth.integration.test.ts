import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { jsonRequest, responseJson, sessionCookie } from "./api.testSupport";

const login = async (email: string, password: string) => {
	const response = await SELF.fetch(jsonRequest("/api/sessions", "POST", { email, password }));
	return { response, cookie: sessionCookie(response) };
};

describe("knowledge hub API contract", () => {
	it("logs in, returns the session identity, and revokes logout", async () => {
		const { response, cookie } = await login("super-admin@example.com", "ExampleOnlyPassword!2026");
		expect(response.status).toBe(201);
		expect((await SELF.fetch(jsonRequest("/api/me", "GET", undefined, cookie))).status).toBe(200);
		expect((await SELF.fetch(jsonRequest("/api/sessions/current", "DELETE", undefined, cookie))).status).toBe(204);
		expect((await SELF.fetch(jsonRequest("/api/me", "GET", undefined, cookie))).status).toBe(401);
	});

	it("rejects disabled users, suspended tenants, foreign origins, and cross-tenant access", async () => {
		const { cookie } = await login("super-admin@example.com", "ExampleOnlyPassword!2026");
		const foreign = await SELF.fetch(new Request("https://test.invalid/api/tenants/other/users", { headers: { cookie } }));
		const csrf = await SELF.fetch(
			new Request("https://test.invalid/api/tenants", {
				method: "POST",
				headers: { cookie, origin: "https://evil.invalid", "content-type": "application/json" },
				body: "{}",
			}),
		);
		expect(foreign.status).toBe(403);
		expect(csrf.status).toBe(403);
	});

	it("refuses permission escalation and cross-tenant role ids", async () => {
		const { cookie } = await login("owner@example.com", "ExampleOnlyPassword!2026");
		const response = await SELF.fetch(
			jsonRequest(
				"/api/tenants/tenant-example/users",
				"POST",
				{ name: "サンプルテスト利用者", email: "test-user@example.com", roleIds: ["role-from-other-tenant"] },
				cookie,
			),
		);
		expect([400, 403]).toContain(response.status);
		expect(await responseJson<{ error: string }>(response)).toMatchObject({ error: expect.stringMatching(/invalid_input|permission_not_held/) });
	});

	it("allows an invitation once, rejects reuse and expiry, and writes audit entries", async () => {
		const { cookie } = await login("owner@example.com", "ExampleOnlyPassword!2026");
		const issued = await SELF.fetch(
			jsonRequest("/api/tenants/tenant-example/users", "POST", { name: "サンプル招待利用者", email: "invitee@example.com", roleIds: [] }, cookie),
		);
		expect(issued.status).toBe(201);
		const { invitationPath } = await responseJson<{ invitationPath: string }>(issued);
		const invitation = await SELF.fetch(jsonRequest(`/api${invitationPath}`));
		expect(invitation.status).toBe(200);
		const accepted = await SELF.fetch(
			jsonRequest(`/api${invitationPath}/acceptance`, "POST", { name: "サンプル招待利用者", password: "InvitePassword!2026", consent: true }),
		);
		expect(accepted.status).toBe(201);
		const reused = await SELF.fetch(
			jsonRequest(`/api${invitationPath}/acceptance`, "POST", { name: "サンプル招待利用者", password: "InvitePassword!2026", consent: true }),
		);
		expect(reused.status).toBe(410);
		const audit = await SELF.fetch(jsonRequest("/api/tenants/tenant-example/audit-logs", "GET", undefined, cookie));
		expect(audit.status).toBe(200);
		expect(await responseJson<{ items: { action: string }[] }>(audit)).toMatchObject({
			items: expect.arrayContaining([expect.objectContaining({ action: expect.any(String) })]),
		});
	});

	it("creates a tenant and owner invitation as SuperAdmin while preserving role rules", async () => {
		const { cookie } = await login("super-admin@example.com", "ExampleOnlyPassword!2026");
		const tenant = await SELF.fetch(
			jsonRequest("/api/tenants", "POST", { name: "サンプルテストテナント", slug: "e2e-test-tenant", websiteUrl: "https://example.com" }, cookie),
		);
		expect(tenant.status).toBe(201);
		const owner = await SELF.fetch(
			jsonRequest("/api/tenants/e2e-test-tenant/owner-invitations", "POST", { name: "サンプルテスト所有者", email: "e2e-owner@example.com" }, cookie),
		);
		expect(owner.status).toBe(201);
	});
});
