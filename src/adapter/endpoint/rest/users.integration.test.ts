import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { jsonRequest, login, responseJson } from "./api.testSupport";

const email = () => `user-${crypto.randomUUID()}@example.com`;

describe("user REST endpoints", () => {
	it("keeps disabled users listed, rejects self-disable, and protects the last Owner", async () => {
		const owner = await login("owner@example.com", "ExampleOnlyPassword!2026");
		const me = await SELF.fetch(jsonRequest("/api/me", "GET", undefined, owner.cookie as string));
		const ownerId = (await responseJson<{ id: string }>(me)).id;
		const invited = await SELF.fetch(
			jsonRequest("/api/tenants/tenant-example/users", "POST", { name: "無効化テスト", email: email(), roleIds: [] }, owner.cookie as string),
		);
		const user = await responseJson<{ user: { id: string } }>(invited);
		const disabled = await SELF.fetch(
			jsonRequest(`/api/tenants/tenant-example/users/${user.user.id}/status`, "PUT", { status: "disabled" }, owner.cookie as string),
		);
		expect(disabled.status).toBe(200);
		const listed = await SELF.fetch(jsonRequest("/api/tenants/tenant-example/users", "GET", undefined, owner.cookie as string));
		expect((await responseJson<{ items: { id: string; status: string }[] }>(listed)).items).toEqual(
			expect.arrayContaining([expect.objectContaining({ id: user.user.id, status: "disabled" })]),
		);
		const selfDisable = await SELF.fetch(
			jsonRequest(`/api/tenants/tenant-example/users/${ownerId}/status`, "PUT", { status: "disabled" }, owner.cookie as string),
		);
		expect(selfDisable.status).toBe(409);
		expect(await responseJson<{ error: string }>(selfDisable)).toEqual({ error: "cannot_disable_self" });
		const removeLastOwner = await SELF.fetch(jsonRequest(`/api/tenants/tenant-example/users/${ownerId}/roles`, "PUT", { roleIds: [] }, owner.cookie as string));
		expect(removeLastOwner.status).toBe(409);
		expect(await responseJson<{ error: string }>(removeLastOwner)).toEqual({ error: "last_owner" });
	});

	it("rejects escalation, foreign roles, and out-of-scope organization assignments", async () => {
		const owner = await login("owner@example.com", "ExampleOnlyPassword!2026");
		const send = <T>(path: string, body: unknown, cookie: string) =>
			SELF.fetch(jsonRequest(`/api/tenants/tenant-example/${path}`, "POST", body, cookie)).then(async (response: Response) => ({
				status: response.status,
				body: await responseJson<T>(response),
			}));
		const ownerCookie = owner.cookie as string;
		const inside = await send<{ id: string }>("organizations", { name: `範囲内-${crypto.randomUUID()}`, parentOrganizationId: null }, ownerCookie);
		const outside = await send<{ id: string }>("organizations", { name: `範囲外-${crypto.randomUUID()}`, parentOrganizationId: null }, ownerCookie);
		const role = await send<{ id: string }>("roles", { name: `メンバー管理者-${crypto.randomUUID()}`, permissions: ["member.manage"] }, ownerCookie);
		const managerEmail = email();
		const issued = await send<{ invitationPath: string }>(
			"users",
			{ name: "全体管理者", email: managerEmail, roleIds: [role.body.id], viewableOrganizationIds: [inside.body.id] },
			ownerCookie,
		);
		await SELF.fetch(
			jsonRequest(`/api${issued.body.invitationPath}/acceptance`, "POST", { name: "全体管理者", password: "InvitePassword!2026", consent: true }),
		);
		const manager = (await login(managerEmail, "InvitePassword!2026")).cookie as string;
		expect(await send("users", { name: "昇格拒否", email: email(), roleIds: ["owner-role"] }, manager)).toEqual({
			status: 403,
			body: { error: "permission_not_held" },
		});
		expect(await send("users", { name: "範囲外", email: email(), roleIds: [], organizationIds: [outside.body.id] }, manager)).toEqual({
			status: 403,
			body: { error: "permission_not_held" },
		});
		expect((await send("users", { name: "範囲内", email: email(), roleIds: [], organizationIds: [inside.body.id] }, manager)).status).toBe(201);
		const foreign = await SELF.fetch(
			jsonRequest(
				"/api/tenants/tenant-example/users",
				"POST",
				{
					name: "外部ロール",
					email: email(),
					roleIds: ["role-from-other-tenant"],
					organizationIds: ["organization-from-other-tenant"],
					viewableOrganizationIds: ["organization-from-other-tenant"],
				},
				owner.cookie as string,
			),
		);
		expect([400, 403]).toContain(foreign.status);
		expect(await responseJson<{ error: string }>(foreign)).toMatchObject({ error: expect.stringMatching(/invalid_input|permission_not_held/) });
	});

	it("rejects login for disabled users and suspended tenants", async () => {
		const owner = await login("owner@example.com", "ExampleOnlyPassword!2026");
		const disabledEmail = email();
		const created = await SELF.fetch(
			jsonRequest("/api/tenants/tenant-example/users", "POST", { name: "ログイン拒否", email: disabledEmail, roleIds: [] }, owner.cookie as string),
		);
		const body = await responseJson<{ user: { id: string }; invitationPath: string }>(created);
		const accepted = await SELF.fetch(
			jsonRequest(`/api${body.invitationPath}/acceptance`, "POST", { name: "ログイン拒否", password: "InvitePassword!2026", consent: true }),
		);
		expect(accepted.status).toBe(201);
		await SELF.fetch(jsonRequest(`/api/tenants/tenant-example/users/${body.user.id}/status`, "PUT", { status: "disabled" }, owner.cookie as string));
		expect((await login(disabledEmail, "InvitePassword!2026")).response.status).toBe(401);
		const superAdmin = await login("super-admin@example.com", "ExampleOnlyPassword!2026");
		const suspended = await SELF.fetch(jsonRequest("/api/tenants/tenant-example/status", "PUT", { status: "suspended" }, superAdmin.cookie as string));
		expect(suspended.status).toBe(200);
		expect((await login("owner@example.com", "ExampleOnlyPassword!2026")).response.status).toBe(401);
		await SELF.fetch(jsonRequest("/api/tenants/tenant-example/status", "PUT", { status: "active" }, superAdmin.cookie as string));
	});
});
