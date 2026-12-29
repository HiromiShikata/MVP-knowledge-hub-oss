import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import type { Clock } from "../../domain/usecase/adapter-interface/Clock";
import type { Repositories } from "../../domain/usecase/adapter-interface/Repositories";
import { DomainError } from "../../domain/usecase/DomainError";
import { TwoFactorUseCase } from "../../domain/usecase/TwoFactorUseCase";
import { D1SecondFactorChallengeRepository } from "./D1SecondFactorChallengeRepository";
import { D1TenantTwoFactorPolicyRepository } from "./D1TenantTwoFactorPolicyRepository";
import { D1UserBackupCodeRepository } from "./D1UserBackupCodeRepository";
import { D1UserTwoFactorRepository } from "./D1UserTwoFactorRepository";

const clock: Clock = { now: () => new Date("2026-12-28T12:34:56.000Z") };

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

describe("D1UserTwoFactorRepository.reserveAttempt", () => {
	it("gives each simultaneous failure its own slot, locks on the fifth, and refuses every attempt while locked", async () => {
		const userId = `two-factor-user-${crypto.randomUUID()}`;
		await env.DB.prepare(
			"INSERT INTO user_two_factors (user_id,secret_ciphertext,pending_secret_ciphertext,enabled_at,last_time_step,failed_attempt_count,locked_until) VALUES (?,?,?,?,?,?,?)",
		)
			.bind(userId, "ciphertext", null, "2026-12-28T00:00:00.000Z", null, 0, null)
			.run();
		const repository = new D1UserTwoFactorRepository(env.DB);
		const now = "2026-12-28T00:00:00.000Z";
		const lockedUntil = "2026-12-28T00:15:00.000Z";
		const results = await Promise.all(Array.from({ length: 50 }, () => repository.reserveAttempt(userId, now, 5, lockedUntil)));
		expect(results.filter((result) => result.outcome === "reserved")).toHaveLength(5);
		expect(results.filter((result) => result.outcome === "locked")).toEqual(Array.from({ length: 45 }, () => ({ outcome: "locked", lockedUntil })));
		expect(await repository.find(userId)).toMatchObject({ failedAttemptCount: 0, lockedUntil });
		expect(await repository.reserveAttempt(userId, "2026-12-28T00:14:59.000Z", 5, lockedUntil)).toEqual({ outcome: "locked", lockedUntil });
	});

	it("opens a new set of slots once the lock has expired", async () => {
		const userId = `two-factor-user-${crypto.randomUUID()}`;
		await env.DB.prepare(
			"INSERT INTO user_two_factors (user_id,secret_ciphertext,pending_secret_ciphertext,enabled_at,last_time_step,failed_attempt_count,locked_until) VALUES (?,?,?,?,?,?,?)",
		)
			.bind(userId, "ciphertext", null, "2026-12-28T00:00:00.000Z", null, 0, "2026-12-28T00:15:00.000Z")
			.run();
		const repository = new D1UserTwoFactorRepository(env.DB);
		expect(await repository.reserveAttempt(userId, "2026-12-28T00:15:00.000Z", 5, "2026-12-28T00:30:00.000Z")).toEqual({ outcome: "reserved" });
		expect(await repository.find(userId)).toMatchObject({ failedAttemptCount: 1, lockedUntil: "2026-12-28T00:15:00.000Z" });
	});

	it("reports no factor for a user without a two-factor record", async () => {
		const repository = new D1UserTwoFactorRepository(env.DB);
		expect(await repository.reserveAttempt(`missing-${crypto.randomUUID()}`, "2026-12-28T00:00:00.000Z", 5, "2026-12-28T00:15:00.000Z")).toEqual({
			outcome: "no_factor",
		});
	});
});

describe("D1 second factor failures under concurrency", () => {
	it("evaluates no more than five of fifty simultaneous wrong codes and locks the factor", async () => {
		const userId = `two-factor-user-${crypto.randomUUID()}`;
		await env.DB.prepare(
			"INSERT INTO user_two_factors (user_id,secret_ciphertext,pending_secret_ciphertext,enabled_at,last_time_step,failed_attempt_count,locked_until) VALUES (?,?,?,?,?,?,?)",
		)
			.bind(userId, "encrypted:AAAAAAAAAAAAAAAAAAAAAAAA", null, "2026-12-28T00:00:00.000Z", null, 0, null)
			.run();
		const twoFactors = new D1UserTwoFactorRepository(env.DB);
		const repositories = {
			twoFactors,
			backupCodes: new D1UserBackupCodeRepository(env.DB),
			secondFactorChallenges: new D1SecondFactorChallengeRepository(env.DB),
			twoFactorPolicies: new D1TenantTwoFactorPolicyRepository(env.DB),
		} as unknown as Repositories;
		let evaluated = 0;
		const countingCipher = {
			encrypt: async (value: string) => value,
			decrypt: async (value: string) => {
				evaluated++;
				return value.replace("encrypted:", "");
			},
		};
		const useCase = new TwoFactorUseCase(repositories, countingCipher, clock);
		const { challengeToken } = await useCase.createSecondFactorChallenge({ id: userId });

		const results = await Promise.allSettled(Array.from({ length: 50 }, () => useCase.completeSecondFactorLogin({ challengeToken, code: "000000" })));

		const outcomes = results.map((result) => (result.status === "rejected" && result.reason instanceof DomainError ? result.reason.code : result.status));
		expect(outcomes.filter((outcome) => outcome === "invalid_second_factor_code")).toHaveLength(5);
		expect(outcomes.filter((outcome) => outcome === "second_factor_locked")).toHaveLength(45);
		expect(evaluated).toBe(5);
		expect(await twoFactors.find(userId)).toMatchObject({ lockedUntil: expect.any(String) });
	});
});
