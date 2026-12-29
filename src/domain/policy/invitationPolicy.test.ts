import { describe, expect, it } from "vitest";
import { invitationExpiresAt, invitationState } from "./invitationPolicy";

describe("invitation policy", () => {
	it("expires invitations exactly seven days after creation", () => {
		expect(invitationExpiresAt(new Date("2026-12-01T00:00:00.000Z")).toISOString()).toBe("2026-12-08T00:00:00.000Z");
	});

	it("gives used precedence and rejects expiry at the boundary", () => {
		const expiresAt = "2026-12-08T00:00:00.000Z";
		expect(invitationState({ expiresAt, usedAt: null }, new Date("2026-12-07T23:59:59.999Z"))).toBe("usable");
		expect(invitationState({ expiresAt, usedAt: null }, new Date(expiresAt))).toBe("expired");
		expect(invitationState({ expiresAt, usedAt: "2026-12-02T00:00:00.000Z" }, new Date(expiresAt))).toBe("used");
	});
});
