import { describe, expect, it } from "vitest";
import type { Actor } from "../entity/Actor";
import { hasPaidAccess, isPaidAccessGateEnabled, isPaymentExempt, requiresPaidAccess } from "./billingPolicy";

const memberActor: Actor = {
	userId: "user-1",
	tenantId: "tenant-1",
	isSuperAdmin: false,
	viewableOrganizationIds: [],
	roles: [{ id: "role-1", isOwner: false, permissions: [] }],
};

const superAdminActor: Actor = { ...memberActor, tenantId: null, isSuperAdmin: true };

describe("hasPaidAccess", () => {
	it.each([
		{ name: "no subscription", status: null, expected: false },
		{ name: "an active subscription", status: "active", expected: true },
		{ name: "a payment failure", status: "payment_failed", expected: false },
		{ name: "an ended subscription", status: "ended", expected: false },
	] as const)("returns $expected for $name", ({ status, expected }) => {
		const subscription = status === null ? null : ({ status } as Parameters<typeof hasPaidAccess>[0]);
		expect(hasPaidAccess(subscription)).toBe(expected);
	});
});

describe("isPaymentExempt", () => {
	it.each([
		{ method: "GET", pathname: "/api/me", expected: true },
		{ method: "DELETE", pathname: "/api/sessions/current", expected: true },
		{ method: "GET", pathname: "/api/tenants/tenant-1", expected: true },
		{ method: "GET", pathname: "/api/tenants/tenant-1/billing", expected: true },
		{ method: "POST", pathname: "/api/tenants/tenant-1/billing/checkout-sessions", expected: true },
		{ method: "POST", pathname: "/api/tenants/tenant-1/billing/customer-portal-sessions", expected: true },
		{ method: "POST", pathname: "/api/tenants/tenant-1/billing", expected: false },
		{ method: "PUT", pathname: "/api/me", expected: false },
		{ method: "GET", pathname: "/api/users", expected: false },
		{ method: "GET", pathname: "/api/tenants/tenant-1/users", expected: false },
		{ method: "GET", pathname: "/api/tenants/tenant-1/audit-logs", expected: false },
		{ method: "POST", pathname: "/api/tenants/tenant-1/users", expected: false },
		{ method: "GET", pathname: "/api/tenants/tenant-1/export", expected: false },
		{ method: "GET", pathname: "/api/roles", expected: false },
	])("returns $expected for $method $pathname", ({ method, pathname, expected }) => {
		expect(isPaymentExempt(method, pathname)).toBe(expected);
	});
});

describe("requiresPaidAccess", () => {
	it.each([
		{ name: "a member on a business route", actor: memberActor, method: "GET", pathname: "/api/users", expected: true },
		{ name: "a member on an exempt route", actor: memberActor, method: "GET", pathname: "/api/me", expected: false },
		{ name: "a super admin on a business route", actor: superAdminActor, method: "GET", pathname: "/api/users", expected: false },
		{ name: "a super admin on tenant creation", actor: superAdminActor, method: "POST", pathname: "/api/tenants", expected: false },
	])("returns $expected for $name", ({ actor, method, pathname, expected }) => {
		expect(requiresPaidAccess(actor, method, pathname)).toBe(expected);
	});
});

describe("isPaidAccessGateEnabled", () => {
	it.each([
		{ value: null, enabled: false },
		{ value: "", enabled: false },
		{ value: "enabled", enabled: true },
		{ value: "ENABLED", enabled: false },
		{ value: " enabled", enabled: false },
		{ value: "off", enabled: false },
		{ value: "true", enabled: false },
		{ value: "disabled", enabled: false },
	])("treats PAID_ACCESS_GATE $value as enabled=$enabled", ({ value, enabled }) => {
		expect(isPaidAccessGateEnabled(value)).toBe(enabled);
	});
});
