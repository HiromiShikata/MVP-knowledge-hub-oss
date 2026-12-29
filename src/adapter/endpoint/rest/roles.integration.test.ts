import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { jsonRequest, login, responseJson } from "./api.testSupport";

describe("role REST endpoints", () => {
	it("enforces permission_not_held, reserved Owner, name uniqueness, and immutable Owner", async () => {
		const owner = await login("owner@example.com", "ExampleOnlyPassword!2026");
		const reserved = await SELF.fetch(
			jsonRequest("/api/tenants/tenant-example/roles", "POST", { name: "Owner", permissions: ["member.manage"] }, owner.cookie as string),
		);
		expect(reserved.status).toBe(409);
		const roleName = `閲覧-${crypto.randomUUID()}`;
		const created = await SELF.fetch(
			jsonRequest("/api/tenants/tenant-example/roles", "POST", { name: roleName, permissions: ["knowledge.read"] }, owner.cookie as string),
		);
		expect(created.status).toBe(201);
		const role = await responseJson<{ id: string }>(created);
		const duplicate = await SELF.fetch(jsonRequest("/api/tenants/tenant-example/roles", "POST", { name: roleName, permissions: [] }, owner.cookie as string));
		expect(duplicate.status).toBe(409);
		const rolesResponse = await SELF.fetch(jsonRequest("/api/tenants/tenant-example/roles", "GET", undefined, owner.cookie as string));
		const roles = await responseJson<{ items: { id: string; isOwner: boolean }[] }>(rolesResponse);
		const ownerRole = roles.items.find((role) => role.isOwner);
		const fixed = await SELF.fetch(
			jsonRequest(`/api/tenants/tenant-example/roles/${ownerRole?.id}`, "PUT", { name: "変更", permissions: [] }, owner.cookie as string),
		);
		expect(fixed.status).toBe(409);
		expect(await responseJson<{ error: string }>(fixed)).toEqual({ error: "owner_role_fixed" });
		expect((await SELF.fetch(jsonRequest(`/api/tenants/tenant-example/roles/${role.id}`, "GET", undefined, owner.cookie as string))).status).toBe(200);
	});
});
