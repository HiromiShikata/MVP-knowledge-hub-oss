import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { jsonRequest, login, responseJson } from "./api.testSupport";

describe("organization REST endpoints", () => {
	it("creates, lists, updates, and deletes organizations while enforcing cycles and children", async () => {
		const owner = await login("owner@example.com", "ExampleOnlyPassword!2026");
		const rootName = `営業-${crypto.randomUUID()}`;
		const rootResponse = await SELF.fetch(
			jsonRequest("/api/tenants/tenant-example/organizations", "POST", { name: rootName, parentOrganizationId: null }, owner.cookie as string),
		);
		expect(rootResponse.status).toBe(201);
		const root = await responseJson<{ id: string }>(rootResponse);
		const duplicate = await SELF.fetch(
			jsonRequest("/api/tenants/tenant-example/organizations", "POST", { name: rootName, parentOrganizationId: null }, owner.cookie as string),
		);
		expect(duplicate.status).toBe(409);
		expect(await responseJson<{ error: string }>(duplicate)).toEqual({ error: "name_taken" });
		const childResponse = await SELF.fetch(
			jsonRequest(
				"/api/tenants/tenant-example/organizations",
				"POST",
				{ name: `開発-${crypto.randomUUID()}`, parentOrganizationId: root.id },
				owner.cookie as string,
			),
		);
		const child = await responseJson<{ id: string }>(childResponse);
		const cycle = await SELF.fetch(
			jsonRequest(`/api/tenants/tenant-example/organizations/${root.id}`, "PUT", { name: rootName, parentOrganizationId: child.id }, owner.cookie as string),
		);
		expect(cycle.status).toBe(409);
		const blocked = await SELF.fetch(jsonRequest(`/api/tenants/tenant-example/organizations/${root.id}`, "DELETE", undefined, owner.cookie as string));
		expect(blocked.status).toBe(409);
		expect((await SELF.fetch(jsonRequest("/api/tenants/tenant-example/organizations", "GET", undefined, owner.cookie as string))).status).toBe(200);
		expect((await SELF.fetch(jsonRequest(`/api/tenants/tenant-example/organizations/${child.id}`, "DELETE", undefined, owner.cookie as string))).status).toBe(
			204,
		);
		expect((await SELF.fetch(jsonRequest(`/api/tenants/tenant-example/organizations/${child.id}`, "DELETE", undefined, owner.cookie as string))).status).toBe(
			204,
		);
	});

	it("imports organizations all-or-nothing and upserts parents in arbitrary row order", async () => {
		const owner = await login("owner@example.com", "ExampleOnlyPassword!2026");
		const suffix = crypto.randomUUID();
		const csv = `組織名,上位組織名\n子-${suffix},親-${suffix}\n親-${suffix},`;
		const imported = await SELF.fetch(jsonRequest("/api/tenants/tenant-example/organization-imports", "POST", { csv }, owner.cookie as string));
		expect(imported.status).toBe(200);
		expect(await responseJson<{ created: number; updated: number }>(imported)).toMatchObject({ created: 2 });
		const bad = await SELF.fetch(
			jsonRequest("/api/tenants/tenant-example/organization-imports", "POST", { csv: `組織名,上位組織名\n,親-${suffix}` }, owner.cookie as string),
		);
		expect(bad.status).toBe(400);
		expect(await responseJson<{ error: string; rows: { line: number; code: string }[] }>(bad)).toMatchObject({
			error: "invalid_csv",
			rows: expect.arrayContaining([expect.objectContaining({ line: 2, code: expect.any(String) })]),
		});
	});

	it("imports users all-or-nothing and refuses unauthorized grants", async () => {
		const owner = await login("owner@example.com", "ExampleOnlyPassword!2026");
		const suffix = crypto.randomUUID();
		const valid = await SELF.fetch(
			jsonRequest(
				"/api/tenants/tenant-example/user-imports",
				"POST",
				{ csv: `氏名,メールアドレス,所属組織,閲覧可能組織,ロール\nCSV利用者-${suffix},csv-${suffix}@example.com,,,` },
				owner.cookie as string,
			),
		);
		expect(valid.status).toBe(200);
		expect((await responseJson<{ created: { email: string; invitationPath: string }[]; updated: string[] }>(valid)).created[0].invitationPath).toMatch(
			/^\/invitations\//,
		);
		const invalid = await SELF.fetch(
			jsonRequest(
				"/api/tenants/tenant-example/user-imports",
				"POST",
				{ csv: "氏名,メールアドレス,所属組織,閲覧可能組織,ロール\n拒否,refusal@example.com,,,role-from-other-tenant" },
				owner.cookie as string,
			),
		);
		expect(invalid.status).toBe(400);
		expect(await responseJson<{ error: string; rows: unknown[] }>(invalid)).toMatchObject({ error: "invalid_csv", rows: expect.any(Array) });
	});
});
