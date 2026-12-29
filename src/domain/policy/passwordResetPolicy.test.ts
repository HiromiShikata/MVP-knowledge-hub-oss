import { describe, expect, it } from "vitest";
import { isPasswordResetRequestAllowed, passwordResetExpiresAt, passwordResetState } from "./passwordResetPolicy";

describe("passwordResetExpiresAt", () => {
	it.each([
		{ createdAt: "2026-12-29T00:00:00.000Z", expiresAt: "2026-12-29T01:00:00.000Z" },
		{ createdAt: "2026-12-31T23:30:00.000Z", expiresAt: "2027-01-01T00:30:00.000Z" },
	])("expires one hour after $createdAt", ({ createdAt, expiresAt }) => {
		expect(passwordResetExpiresAt(new Date(createdAt)).toISOString()).toBe(expiresAt);
	});
});

describe("passwordResetState", () => {
	const expiresAt = "2026-12-29T01:00:00.000Z";
	it.each([
		{ name: "before the expiry", usedAt: null, now: "2026-12-29T00:59:59.999Z", expected: "usable" },
		{ name: "at the expiry instant", usedAt: null, now: expiresAt, expected: "expired" },
		{ name: "after the expiry", usedAt: null, now: "2026-12-29T02:00:00.000Z", expected: "expired" },
		{ name: "used before the expiry", usedAt: "2026-12-29T00:10:00.000Z", now: "2026-12-29T00:20:00.000Z", expected: "used" },
		{ name: "used and expired", usedAt: "2026-12-29T00:10:00.000Z", now: "2026-12-29T02:00:00.000Z", expected: "used" },
	])("is $expected $name", ({ usedAt, now, expected }) => {
		expect(passwordResetState({ expiresAt, usedAt }, new Date(now))).toBe(expected);
	});
});

describe("isPasswordResetRequestAllowed", () => {
	it.each([
		{ recentRequests: 0, allowed: true },
		{ recentRequests: 2, allowed: true },
		{ recentRequests: 3, allowed: false },
		{ recentRequests: 9, allowed: false },
	])("allows a request after $recentRequests recent requests: $allowed", ({ recentRequests, allowed }) => {
		expect(isPasswordResetRequestAllowed(recentRequests)).toBe(allowed);
	});
});
