import { describe, expect, it } from "vitest";
import type { Actor } from "../entity/Actor";
import { canViewOrganizationScoped, expandOrganizationIds, wouldCreateOrganizationCycle } from "./organizationPolicy";

const organizations = [
	{ id: "root", parentOrganizationId: null },
	{ id: "child", parentOrganizationId: "root" },
	{ id: "grandchild", parentOrganizationId: "child" },
	{ id: "other", parentOrganizationId: null },
];

const actor = (overrides: Partial<Actor> = {}): Actor => ({
	userId: "user-1",
	tenantId: "tenant-a",
	isSuperAdmin: false,
	viewableOrganizationIds: ["root", "child", "grandchild"],
	roles: [{ id: "role-1", isOwner: false, permissions: ["member.manage"] }],
	...overrides,
});

describe("organization policy", () => {
	it("expands every descendant from each root in a table-driven set", () => {
		const cases = [
			{ roots: [], expected: [] },
			{ roots: ["root"], expected: ["root", "child", "grandchild"] },
			{ roots: ["child"], expected: ["child", "grandchild"] },
			{ roots: ["other"], expected: ["other"] },
			{ roots: ["root", "other"], expected: ["root", "child", "grandchild", "other"] },
		];
		for (const testCase of cases) expect(expandOrganizationIds(testCase.roots, organizations)).toEqual(testCase.expected);
	});

	it("rejects cycles and accepts null or unrelated parents", () => {
		const cases = [
			{ organizationId: "root", parentOrganizationId: "grandchild", expected: true },
			{ organizationId: "child", parentOrganizationId: "child", expected: true },
			{ organizationId: "root", parentOrganizationId: "other", expected: false },
			{ organizationId: "root", parentOrganizationId: null, expected: false },
		];
		for (const testCase of cases)
			expect(wouldCreateOrganizationCycle(testCase.organizationId, testCase.parentOrganizationId, organizations)).toBe(testCase.expected);
	});

	it("enforces tenant, owner, unscoped, and viewable organization access", () => {
		const cases = [
			{ actor: actor(), tenant: "tenant-b", ids: ["root"], expected: false },
			{ actor: actor({ isSuperAdmin: true }), tenant: "tenant-b", ids: ["other"], expected: true },
			{ actor: actor({ roles: [{ id: "owner", isOwner: true, permissions: [] }] }), tenant: "tenant-a", ids: ["other"], expected: true },
			{ actor: actor(), tenant: "tenant-a", ids: [], expected: true },
			{ actor: actor(), tenant: "tenant-a", ids: ["child"], expected: true },
			{ actor: actor({ viewableOrganizationIds: ["other"] }), tenant: "tenant-a", ids: ["root"], expected: false },
		];
		for (const testCase of cases) expect(canViewOrganizationScoped(testCase.actor, testCase.tenant, testCase.ids)).toBe(testCase.expected);
	});
});
