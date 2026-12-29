import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { jsonRequest, login, responseJson } from "./api.testSupport";

const uniqueEmail = () => `invitation-${crypto.randomUUID()}@example.com`;

describe("invitation REST endpoints", () => {
	it("requires consent, accepts once, stores consent, and rejects a reused invitation", async () => {
		const owner = await login("owner@example.com", "ExampleOnlyPassword!2026");
		const email = uniqueEmail();
		const issued = await SELF.fetch(
			jsonRequest("/api/tenants/tenant-example/users", "POST", { name: "同意テスト", email, roleIds: [] }, owner.cookie as string),
		);
		const { invitationPath } = await responseJson<{ invitationPath: string }>(issued);
		const withoutConsent = await SELF.fetch(
			jsonRequest(`/api${invitationPath}/acceptance`, "POST", { name: "同意テスト", password: "InvitePassword!2026", consent: false }),
		);
		expect(withoutConsent.status).toBe(400);
		const accepted = await SELF.fetch(
			jsonRequest(`/api${invitationPath}/acceptance`, "POST", { name: "同意テスト", password: "InvitePassword!2026", consent: true }),
		);
		expect(accepted.status).toBe(201);
		expect((await responseJson<{ user: { name: string } }>(accepted)).user.name).toBe("同意テスト");
		expect(
			(await SELF.fetch(jsonRequest(`/api${invitationPath}/acceptance`, "POST", { name: "同意テスト", password: "InvitePassword!2026", consent: true })))
				.status,
		).toBe(410);
		const user = await env.DB.prepare("SELECT consented_at FROM users WHERE lower(email) = ?").bind(email).first<{ consented_at: string | null }>();
		expect(user?.consented_at).not.toBeNull();
	});

	it("returns expired after D1 expiry update and reissue invalidates the old invitation", async () => {
		const owner = await login("owner@example.com", "ExampleOnlyPassword!2026");
		const email = uniqueEmail();
		const issued = await SELF.fetch(
			jsonRequest("/api/tenants/tenant-example/users", "POST", { name: "再発行テスト", email, roleIds: [] }, owner.cookie as string),
		);
		const first = await responseJson<{ invitationPath: string }>(issued);
		const user = await env.DB.prepare("SELECT id FROM users WHERE lower(email) = ?").bind(email).first<{ id: string }>();
		await env.DB.prepare("UPDATE account_invitations SET expires_at = ? WHERE user_id = ?").bind("2020-01-01T00:00:00.000Z", user?.id).run();
		expect((await SELF.fetch(jsonRequest(`/api${first.invitationPath}`))).status).toBe(410);
		const reissued = await SELF.fetch(jsonRequest(`/api/tenants/tenant-example/users/${user?.id}/invitations`, "POST", {}, owner.cookie as string));
		expect(reissued.status).toBe(201);
		const second = await responseJson<{ invitationPath: string }>(reissued);
		expect((await SELF.fetch(jsonRequest(`/api${first.invitationPath}`))).status).toBe(410);
		expect((await SELF.fetch(jsonRequest(`/api${second.invitationPath}`))).status).toBe(200);
	});

	it("keeps the first name and password when the REST invitation is accepted again", async () => {
		const owner = await login("owner@example.com", "ExampleOnlyPassword!2026");
		const email = uniqueEmail();
		const issued = await SELF.fetch(
			jsonRequest("/api/tenants/tenant-example/users", "POST", { name: "招待時の名前", email, roleIds: [] }, owner.cookie as string),
		);
		const { invitationPath, user } = await responseJson<{ invitationPath: string; user: { id: string } }>(issued);
		const first = await SELF.fetch(
			jsonRequest(`/api${invitationPath}/acceptance`, "POST", { name: "最初に決めた名前", password: "FirstInvitePassword!2026", consent: true }),
		);
		expect(first.status).toBe(201);
		const second = await SELF.fetch(
			jsonRequest(`/api${invitationPath}/acceptance`, "POST", { name: "二度目に送る名前", password: "SecondInvitePassword!2026", consent: true }),
		);
		expect(second.status).toBe(410);
		expect((await login(email, "FirstInvitePassword!2026")).response.status).toBe(201);
		expect((await login(email, "SecondInvitePassword!2026")).response.status).toBe(401);
		const stored = await env.DB.prepare("SELECT name,status FROM users WHERE id=?").bind(user.id).first<{ name: string; status: string }>();
		expect(stored).toEqual({ name: "最初に決めた名前", status: "active" });
	});
});
