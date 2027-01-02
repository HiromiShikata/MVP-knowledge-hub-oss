import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { D1PasswordLoginAttemptRepository } from "./D1PasswordLoginAttemptRepository";

describe("D1PasswordLoginAttemptRepository.reserveAttempt", () => {
	it("gives each simultaneous attempt its own slot, locks on the fifth, and refuses every attempt while locked", async () => {
		const email = `attempt-${crypto.randomUUID()}@example.com`;
		const repository = new D1PasswordLoginAttemptRepository(env.DB);
		const now = "2026-12-28T00:00:00.000Z";
		const lockedUntil = "2026-12-28T00:15:00.000Z";
		const results = await Promise.all(Array.from({ length: 50 }, () => repository.reserveAttempt(email, now, 5, lockedUntil)));
		expect(results.filter((result) => result.outcome === "reserved")).toHaveLength(5);
		expect(results.filter((result) => result.outcome === "locked")).toEqual(Array.from({ length: 45 }, () => ({ outcome: "locked", lockedUntil })));
		expect(await repository.reserveAttempt(email, "2026-12-28T00:14:59.000Z", 5, lockedUntil)).toEqual({ outcome: "locked", lockedUntil });
	});

	it("reserves attempts again once the lock has expired", async () => {
		const email = `attempt-${crypto.randomUUID()}@example.com`;
		const repository = new D1PasswordLoginAttemptRepository(env.DB);
		const lockedUntil = "2026-12-28T00:15:00.000Z";
		for (let attempt = 0; attempt < 5; attempt += 1) await repository.reserveAttempt(email, "2026-12-28T00:00:00.000Z", 5, lockedUntil);
		expect(await repository.reserveAttempt(email, "2026-12-28T00:15:00.000Z", 5, "2026-12-28T00:30:00.000Z")).toEqual({ outcome: "reserved" });
	});
});

describe("D1PasswordLoginAttemptRepository.clearFailures", () => {
	it("starts counting from zero after the failed attempts are cleared", async () => {
		const email = `attempt-${crypto.randomUUID()}@example.com`;
		const repository = new D1PasswordLoginAttemptRepository(env.DB);
		const now = "2026-12-28T00:00:00.000Z";
		const lockedUntil = "2026-12-28T00:15:00.000Z";
		const before = [];
		for (let attempt = 0; attempt < 4; attempt += 1) before.push(await repository.reserveAttempt(email, now, 5, lockedUntil));
		await repository.clearFailures(email);
		const after = [];
		for (let attempt = 0; attempt < 8; attempt += 1) after.push(await repository.reserveAttempt(email, now, 5, lockedUntil));
		expect(before.every((result) => result.outcome === "reserved")).toBe(true);
		expect(after.filter((result) => result.outcome === "reserved")).toHaveLength(5);
		expect(after.filter((result) => result.outcome === "locked")).toHaveLength(3);
	});
});
