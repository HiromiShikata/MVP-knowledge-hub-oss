import { describe, expect, it } from "vitest";
import type { Actor } from "../entity/Actor";
import { permissionCodes } from "../entity/Permission";
import { actorCan, actorPermissions, canGrantPermissions } from "./permissionPolicy";

const memberActor: Actor = {
	userId: "user-1",
	tenantId: "tenant-a",
	isSuperAdmin: false,
	viewableOrganizationIds: [],
	roles: [{ id: "role-1", isOwner: false, permissions: ["member.manage", "role.manage"] }],
};

describe("permission policy", () => {
	it("returns the exact effective permissions for SuperAdmin, Owner, and custom roles", () => {
		const superAdmin = { ...memberActor, isSuperAdmin: true };
		const owner = { ...memberActor, roles: [{ id: "owner", isOwner: true, permissions: [] }] };
		expect(actorPermissions(superAdmin)).toEqual(permissionCodes);
		expect(actorPermissions(owner)).toEqual(permissionCodes.filter((code) => code !== "tenant.manage"));
		expect(actorPermissions(memberActor)).toEqual(["member.manage", "role.manage"]);
	});

	it("enforces tenant isolation and never grants tenant.manage", () => {
		expect(actorCan(memberActor, "member.manage", "tenant-a")).toBe(true);
		expect(actorCan(memberActor, "member.manage", "tenant-b")).toBe(false);
		expect(canGrantPermissions(memberActor, ["member.manage"], "tenant-a")).toBe(true);
		expect(canGrantPermissions(memberActor, ["tenant.manage"], "tenant-a")).toBe(false);
		expect(canGrantPermissions(memberActor, ["member.manage"], "tenant-b")).toBe(false);
	});
});
