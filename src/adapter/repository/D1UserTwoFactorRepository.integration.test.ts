import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { D1UserTwoFactorRepository } from "./D1UserTwoFactorRepository";

describe("D1UserTwoFactorRepository.consumeTimeStep", () => {
	it("atomically accepts a newer step once and rejects the same step on a concurrent request", async () => {
		const userId = `two-factor-user-${crypto.randomUUID()}`;
		await env.DB.prepare(
			"INSERT INTO user_two_factors (user_id,secret_ciphertext,pending_secret_ciphertext,enabled_at,last_time_step,failed_attempt_count,locked_until) VALUES (?,?,?,?,?,?,?)",
		)
			.bind(userId, "ciphertext", null, "2026-12-28T00:00:00.000Z", null, 0, null)
			.run();
		const repository = new D1UserTwoFactorRepository(env.DB);
		const results = await Promise.all([repository.consumeTimeStep(userId, 123), repository.consumeTimeStep(userId, 123)]);
		expect(results.filter(Boolean)).toHaveLength(1);
		expect(results.filter((result) => !result)).toHaveLength(1);
		expect(await repository.consumeTimeStep(userId, 122)).toBe(false);
		expect(await repository.consumeTimeStep(userId, 124)).toBe(true);
	});
});

describe("D1UserTwoFactorRepository.incrementFailure", () => {
	it("gives each simultaneous failure its own count and locks on the fifth", async () => {
		const userId = `two-factor-user-${crypto.randomUUID()}`;
		await env.DB.prepare(
			"INSERT INTO user_two_factors (user_id,secret_ciphertext,pending_secret_ciphertext,enabled_at,last_time_step,failed_attempt_count,locked_until) VALUES (?,?,?,?,?,?,?)",
		)
			.bind(userId, "ciphertext", null, "2026-12-28T00:00:00.000Z", null, 0, null)
			.run();
		const repository = new D1UserTwoFactorRepository(env.DB);
		const lockedUntil = "2026-12-28T00:15:00.000Z";
		const results = await Promise.all(Array.from({ length: 5 }, () => repository.incrementFailure(userId, 5, lockedUntil)));
		expect(results.map((result) => result?.failedAttemptCount).sort((a, b) => (a ?? -1) - (b ?? -1))).toEqual([0, 1, 2, 3, 4]);
		expect(results.filter((result) => result?.lockedUntil === lockedUntil)).toHaveLength(1);
		expect(await repository.find(userId)).toMatchObject({ failedAttemptCount: 0, lockedUntil });
	});
});
