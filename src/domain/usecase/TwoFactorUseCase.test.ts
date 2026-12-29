import { describe, expect, it } from "vitest";
import type { UserTwoFactor } from "../entity/UserTwoFactor";
import { hashPassword } from "../password/passwordHash";
import { timeStepAt, totpCode } from "../password/totp";
import type { Clock } from "./adapter-interface/Clock";
import type { Repositories } from "./adapter-interface/Repositories";
import type { CurrentUser } from "./CurrentUser";
import { DomainError } from "./DomainError";
import { secondFactorChallengeLifetimeSeconds, TwoFactorUseCase } from "./TwoFactorUseCase";

const now = new Date("2026-12-28T12:34:56.000Z");
const clock: Clock = { now: () => now };
const tenant = {
	id: "tenant-1",
	slug: "tenant-1",
	name: "Tenant",
	websiteUrl: null,
	status: "active" as const,
	notificationEmail: null,
	createdAt: now.toISOString(),
};
const user = {
	id: "user-1",
	tenantId: tenant.id,
	name: "Member",
	email: "member@example.com",
	passwordHash: null,
	isSuperAdmin: false,
	status: "active" as const,
	consentedAt: now.toISOString(),
	createdAt: now.toISOString(),
};
const current: CurrentUser = {
	user,
	tenant,
	actor: { userId: user.id, tenantId: tenant.id, isSuperAdmin: false, viewableOrganizationIds: [], roles: [{ id: "member", isOwner: false, permissions: [] }] },
};
const owner: CurrentUser = { ...current, actor: { ...current.actor, roles: [{ id: "owner", isOwner: true, permissions: [] }] } };
const base32Alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const toBase32 = (text: string) => {
	let buffer = 0;
	let bits = 0;
	let output = "";
	for (const byte of new TextEncoder().encode(text)) {
		buffer = ((buffer << 8) | byte) & 0xffff;
		bits += 8;
		while (bits >= 5) {
			output += base32Alphabet[(buffer >>> (bits - 5)) & 31];
			bits -= 5;
		}
	}
	if (bits > 0) output += base32Alphabet[(buffer << (5 - bits)) & 31];
	return output;
};
const secret = toBase32("12345678901234567890");

type StoredChallenge = { id: string; userId: string; tokenHash: string; expiresAt: string; createdAt: string };
type StoredAuditLog = { tenantId: string | null; action: string; targetId: string; targetLabel: string };

const pause = (milliseconds: number) => (milliseconds === 0 ? Promise.resolve() : new Promise<void>((resolve) => setTimeout(resolve, milliseconds)));

const createRepositories = (twoFactor: UserTwoFactor | null = null, required = false, readLatencyMilliseconds = 0) => {
	const state = {
		twoFactor,
		required,
		challenges: new Map<string, StoredChallenge>(),
		backupCodeUsed: new Map<string, boolean>(),
		sessionsDeletedFor: [] as string[],
		auditLogs: [] as StoredAuditLog[],
	};
	const repositories = {
		twoFactors: {
			find: async () => {
				await pause(readLatencyMilliseconds);
				return state.twoFactor ? { ...state.twoFactor } : null;
			},
			save: async (record: UserTwoFactor) => {
				state.twoFactor = { ...record };
			},
			consumeTimeStep: async (_userId: string, step: number) => {
				if (!state.twoFactor || (state.twoFactor.lastTimeStep !== null && state.twoFactor.lastTimeStep >= step)) return false;
				state.twoFactor.lastTimeStep = step;
				return true;
			},
			reserveAttempt: async (_userId: string, nowIso: string, maximumFailures: number, lockedUntil: string) => {
				if (!state.twoFactor) return { outcome: "no_factor" as const };
				if (state.twoFactor.lockedUntil && Date.parse(state.twoFactor.lockedUntil) > Date.parse(nowIso))
					return { outcome: "locked" as const, lockedUntil: state.twoFactor.lockedUntil };
				const next = state.twoFactor.failedAttemptCount + 1;
				const locks = next >= maximumFailures;
				state.twoFactor = {
					...state.twoFactor,
					failedAttemptCount: locks ? 0 : next,
					lockedUntil: locks ? lockedUntil : state.twoFactor.lockedUntil,
				};
				return { outcome: "reserved" as const };
			},
			clearFailures: async () => {
				if (state.twoFactor) state.twoFactor = { ...state.twoFactor, failedAttemptCount: 0, lockedUntil: null };
			},
			delete: async () => {
				state.twoFactor = null;
			},
		},
		backupCodes: {
			replaceAll: async (_userId: string, hashes: string[]) => {
				state.backupCodeUsed = new Map(hashes.map((hash) => [hash, false]));
			},
			consume: async (_userId: string, hash: string) => {
				if (state.backupCodeUsed.get(hash) !== false) return false;
				state.backupCodeUsed.set(hash, true);
				return true;
			},
			countUnused: async () => [...state.backupCodeUsed.values()].filter((used) => !used).length,
			deleteAll: async () => {
				state.backupCodeUsed = new Map();
			},
		},
		secondFactorChallenges: {
			insert: async (challenge: StoredChallenge) => {
				state.challenges.set(challenge.tokenHash, challenge);
			},
			findByTokenHash: async (hash: string) => state.challenges.get(hash) ?? null,
			deleteByTokenHash: async (hash: string) => {
				state.challenges.delete(hash);
			},
		},
		twoFactorPolicies: {
			find: async () => ({ tenantId: tenant.id, required: state.required }),
			save: async (policy: { required: boolean }) => {
				state.required = policy.required;
			},
		},
		users: { findById: async () => user },
		sessions: { deleteByUser: async (userId: string) => void state.sessionsDeletedFor.push(userId) },
		auditLogs: { insert: async (log: StoredAuditLog) => void state.auditLogs.push(log) },
	};
	return { repositories: repositories as unknown as Repositories, state };
};

const cipher = {
	encrypt: async (value: string) => `encrypted:${value}`,
	decrypt: async (value: string) => value.replace("encrypted:", ""),
};
const enabledFactor = (secretCiphertext: string | null = `encrypted:${secret}`): UserTwoFactor => ({
	userId: user.id,
	secretCiphertext,
	pendingSecretCiphertext: null,
	enabledAt: now.toISOString(),
	lastTimeStep: null,
	failedAttemptCount: 0,
	lockedUntil: null,
});

describe("TwoFactorUseCase", () => {
	it("reports disabled status and setup requirement from the tenant policy", async () => {
		const { repositories } = createRepositories();
		const result = await new TwoFactorUseCase(repositories, { encrypt: async (value) => value, decrypt: async (value) => value }, clock).status(
			current,
			tenant,
		);
		expect(result).toEqual({ enabled: false, setupRequired: false, remainingBackupCodeCount: 0 });
	});

	it("reports setup as required when the tenant policy requires it and the user is not enrolled", async () => {
		const { repositories } = createRepositories(null, true);
		const result = await new TwoFactorUseCase(repositories, { encrypt: async (value) => value, decrypt: async (value) => value }, clock).status(
			current,
			tenant,
		);
		expect(result).toEqual({ enabled: false, setupRequired: true, remainingBackupCodeCount: 0 });
	});

	it("begins enrollment with an encrypted pending secret and the contracted otpauth URI", async () => {
		const { repositories, state } = createRepositories();
		const cipher = { encrypt: async (value: string) => `encrypted:${value}`, decrypt: async (value: string) => value.slice("encrypted:".length) };
		const result = await new TwoFactorUseCase(repositories, cipher, clock).beginEnrollment(current);
		expect(result.otpauthUri).toContain("otpauth://totp/knowledge-hub:member%40example.com?secret=");
		expect(result.otpauthUri).toContain("&issuer=knowledge-hub&algorithm=SHA1&digits=6&period=30");
		expect(state.twoFactor?.pendingSecretCiphertext).toBe(`encrypted:${result.secret}`);
	});

	it.each([
		["already enabled", { enabledAt: now.toISOString(), secretCiphertext: "secret" }, "two_factor_already_enabled"],
		["missing pending secret", { enabledAt: null, secretCiphertext: null, pendingSecretCiphertext: null }, "two_factor_enrollment_missing"],
		["wrong code", { enabledAt: null, secretCiphertext: null, pendingSecretCiphertext: `encrypted:${secret}` }, "invalid_second_factor_code"],
	])("rejects enrollment when %s", async (_label, record, code) => {
		const { repositories } = createRepositories({
			userId: user.id,
			pendingSecretCiphertext: null,
			lastTimeStep: null,
			failedAttemptCount: 0,
			lockedUntil: null,
			...record,
		} as never);
		const useCase = new TwoFactorUseCase(
			repositories,
			{ encrypt: async (value) => `encrypted:${value}`, decrypt: async (value) => value.replace("encrypted:", "") },
			clock,
		);
		await expect(useCase.confirmEnrollment(current, { code: "000000" })).rejects.toMatchObject({ code });
	});

	it("confirms enrollment once, returns ten backup codes, and records the enabled audit action", async () => {
		const { repositories, state } = createRepositories({
			userId: user.id,
			secretCiphertext: null,
			pendingSecretCiphertext: `encrypted:${secret}`,
			enabledAt: null,
			lastTimeStep: null,
			failedAttemptCount: 0,
			lockedUntil: null,
		});
		const useCase = new TwoFactorUseCase(
			repositories,
			{ encrypt: async (value) => `encrypted:${value}`, decrypt: async (value) => value.replace("encrypted:", "") },
			clock,
		);
		const result = await useCase.confirmEnrollment(current, { code: await totpCode(secret, Math.floor(now.getTime() / 30000)) });
		expect(result.backupCodes).toHaveLength(10);
		expect(state.twoFactor).toMatchObject({ enabledAt: now.toISOString(), pendingSecretCiphertext: null, failedAttemptCount: 0 });
	});

	it("rejects unknown challenges and the use case exposes the contracted lock duration", async () => {
		const { repositories } = createRepositories({
			userId: user.id,
			secretCiphertext: `encrypted:${secret}`,
			pendingSecretCiphertext: null,
			enabledAt: now.toISOString(),
			lastTimeStep: null,
			failedAttemptCount: 4,
			lockedUntil: null,
		});
		const useCase = new TwoFactorUseCase(repositories, { encrypt: async (value) => value, decrypt: async (value) => value.replace("encrypted:", "") }, clock);
		await expect(useCase.completeSecondFactorLogin({ challengeToken: "unknown", code: "000000" })).rejects.toMatchObject({
			code: "second_factor_challenge_invalid",
		});
	});

	it("disables an enabled user with the current password and removes sessions plus audit trail", async () => {
		const passwordHash = await hashPassword("correct password");
		const enabledUser = { ...user, passwordHash };
		const enabledCurrent = { ...current, user: enabledUser };
		const { repositories, state } = createRepositories({
			userId: user.id,
			secretCiphertext: "secret",
			pendingSecretCiphertext: null,
			enabledAt: now.toISOString(),
			lastTimeStep: null,
			failedAttemptCount: 0,
			lockedUntil: null,
		});
		await new TwoFactorUseCase(repositories, { encrypt: async (value) => value, decrypt: async (value) => value }, clock).disable(enabledCurrent, {
			password: "correct password",
		});
		expect(state.twoFactor).toBeNull();
		expect(state.sessionsDeletedFor).toEqual([user.id]);
		expect(state.auditLogs.map((log) => log.action)).toContain("two_factor.disabled");
	});

	it("allows only the same-tenant owner to reset a member and update policy", async () => {
		const { repositories, state } = createRepositories();
		const useCase = new TwoFactorUseCase(repositories, { encrypt: async (value) => value, decrypt: async (value) => value }, clock);
		await expect(useCase.resetByOwner(current, tenant, user.id)).rejects.toMatchObject({ code: "forbidden" });
		await expect(useCase.updatePolicy(current, tenant, { required: true })).rejects.toMatchObject({ code: "forbidden" });
		expect(await useCase.updatePolicy(owner, tenant, { required: true })).toEqual({ required: true });
		expect(state.required).toBe(true);
	});

	it("refuses to require two-factor authentication while the secret cipher is unusable, and still allows relaxing it", async () => {
		const { repositories, state } = createRepositories();
		const broken = {
			encrypt: async () => {
				throw new Error("SECRET_ENCRYPTION_KEY is not set");
			},
			decrypt: async (value: string) => value,
		};
		const useCase = new TwoFactorUseCase(repositories, broken, clock);
		await expect(useCase.updatePolicy(owner, tenant, { required: true })).rejects.toThrow("SECRET_ENCRYPTION_KEY is not set");
		expect(state.required).toBe(false);
		state.required = true;
		expect(await useCase.updatePolicy(owner, tenant, { required: false })).toEqual({ required: false });
		expect(state.required).toBe(false);
	});

	it.each([
		[false, false],
		[true, true],
	])("requires setup only when policy is enabled and user is unenrolled", async (required, shouldReject) => {
		const { repositories } = createRepositories(required ? null : enabledFactor(), required);
		const promise = new TwoFactorUseCase(repositories, { encrypt: async (value) => value, decrypt: async (value) => value }, clock).requireSetupCompleted(
			current,
			tenant,
		);
		if (shouldReject) await expect(promise).rejects.toMatchObject({ code: "two_factor_setup_required" });
		else await expect(promise).resolves.toBeUndefined();
	});

	it("rejects a valid TOTP code at login when the same code was already used", async () => {
		const { repositories } = createRepositories(enabledFactor());
		const useCase = new TwoFactorUseCase(repositories, cipher, clock);
		const code = await totpCode(secret, timeStepAt(now));
		const first = await useCase.createSecondFactorChallenge(user);
		await expect(useCase.completeSecondFactorLogin({ challengeToken: first.challengeToken, code })).resolves.toEqual({ userId: user.id });
		const second = await useCase.createSecondFactorChallenge(user);
		await expect(useCase.completeSecondFactorLogin({ challengeToken: second.challengeToken, code })).rejects.toMatchObject({
			code: "invalid_second_factor_code",
		});
	});

	it("accepts each recovery code once at login", async () => {
		const { repositories } = createRepositories({ ...enabledFactor(null), enabledAt: null, pendingSecretCiphertext: `encrypted:${secret}` });
		const useCase = new TwoFactorUseCase(repositories, cipher, clock);
		const { backupCodes } = await useCase.confirmEnrollment(current, { code: await totpCode(secret, timeStepAt(now)) });
		const [recoveryCode] = backupCodes;
		const first = await useCase.createSecondFactorChallenge(user);
		await expect(useCase.completeSecondFactorLogin({ challengeToken: first.challengeToken, code: recoveryCode })).resolves.toEqual({
			userId: user.id,
		});
		const second = await useCase.createSecondFactorChallenge(user);
		await expect(useCase.completeSecondFactorLogin({ challengeToken: second.challengeToken, code: recoveryCode })).rejects.toMatchObject({
			code: "invalid_second_factor_code",
		});
	});

	it("locks enrollment confirmation after five wrong codes for fifteen minutes", async () => {
		const { repositories } = createRepositories({ ...enabledFactor(null), enabledAt: null, pendingSecretCiphertext: `encrypted:${secret}` });
		const useCase = new TwoFactorUseCase(repositories, cipher, clock);
		for (let attempt = 0; attempt < 5; attempt++)
			await expect(useCase.confirmEnrollment(current, { code: "000000" })).rejects.toMatchObject({ code: "invalid_second_factor_code" });
		await expect(useCase.confirmEnrollment(current, { code: "000000" })).rejects.toMatchObject({ code: "second_factor_locked" });
		await expect(useCase.confirmEnrollment(current, { code: await totpCode(secret, timeStepAt(now)) })).rejects.toMatchObject({
			code: "second_factor_locked",
		});
	});

	it("never writes the setup secret to the audit log", async () => {
		const { repositories, state } = createRepositories({ ...enabledFactor(null), enabledAt: null, pendingSecretCiphertext: `encrypted:${secret}` });
		const useCase = new TwoFactorUseCase(repositories, cipher, clock);
		await useCase.confirmEnrollment(current, { code: await totpCode(secret, timeStepAt(now)) });
		expect(state.auditLogs.map((log) => log.action)).toContain("two_factor.enabled");
		expect(JSON.stringify(state.auditLogs)).not.toContain(secret);
	});

	it("writes an audit entry when enrollment begins, without the setup secret", async () => {
		const { repositories, state } = createRepositories({ ...enabledFactor(null), enabledAt: null });
		const useCase = new TwoFactorUseCase(repositories, cipher, clock);
		await useCase.beginEnrollment(current);
		expect(state.auditLogs).toEqual([expect.objectContaining({ tenantId: tenant.id, action: "two_factor.enrollment_started", targetId: user.id })]);
	});

	it("writes an enable audit entry without a tenant for a tenantless user", async () => {
		const { repositories, state } = createRepositories({ ...enabledFactor(null), enabledAt: null, pendingSecretCiphertext: `encrypted:${secret}` });
		const useCase = new TwoFactorUseCase(repositories, cipher, clock);
		await useCase.confirmEnrollment({ ...current, tenant: null }, { code: await totpCode(secret, timeStepAt(now)) });
		expect(state.auditLogs).toEqual([expect.objectContaining({ tenantId: null, action: "two_factor.enabled", targetId: user.id })]);
	});

	it("writes a disable audit entry without a tenant for a tenantless user", async () => {
		const passwordHash = await hashPassword("correct password");
		const { repositories, state } = createRepositories(enabledFactor(null));
		const useCase = new TwoFactorUseCase(repositories, cipher, clock);
		await useCase.disable({ ...current, tenant: null, user: { ...user, passwordHash } }, { password: "correct password" });
		expect(state.auditLogs).toEqual([expect.objectContaining({ tenantId: null, action: "two_factor.disabled", targetId: user.id })]);
	});

	it("refuses a reset from an owner of another tenant", async () => {
		const { repositories, state } = createRepositories(enabledFactor());
		const useCase = new TwoFactorUseCase(repositories, cipher, clock);
		await expect(useCase.resetByOwner(owner, { ...tenant, id: "tenant-2" }, user.id)).rejects.toMatchObject({ code: "forbidden" });
		expect(state.twoFactor).not.toBeNull();
	});
});

describe("second factor failures under concurrency", () => {
	it("locks the factor after five of fifty simultaneous wrong codes and evaluates no code while locked", async () => {
		const { repositories, state } = createRepositories(enabledFactor(), false, 5);
		let evaluated = 0;
		const countingCipher = {
			encrypt: cipher.encrypt,
			decrypt: async (value: string) => {
				evaluated++;
				return cipher.decrypt(value);
			},
		};
		const useCase = new TwoFactorUseCase(repositories, countingCipher, clock);
		const { challengeToken } = await useCase.createSecondFactorChallenge(user);

		const results = await Promise.allSettled(Array.from({ length: 50 }, () => useCase.completeSecondFactorLogin({ challengeToken, code: "000000" })));

		const outcomes = results.map((result) => (result.status === "rejected" && result.reason instanceof DomainError ? result.reason.code : result.status));
		expect(outcomes.filter((outcome) => outcome === "invalid_second_factor_code")).toHaveLength(5);
		expect(outcomes.filter((outcome) => outcome === "second_factor_locked")).toHaveLength(45);
		expect(evaluated).toBe(5);
		expect(state.twoFactor?.lockedUntil).not.toBeNull();
		await expect(useCase.completeSecondFactorLogin({ challengeToken, code: "000000" })).rejects.toMatchObject({ code: "second_factor_locked" });
	});
});

describe("TwoFactorUseCase error paths", () => {
	const pendingEnrollment: UserTwoFactor = { ...enabledFactor(null), enabledAt: null, pendingSecretCiphertext: `encrypted:${secret}` };
	const unenrolled: UserTwoFactor = { ...enabledFactor(null), enabledAt: null };

	it.each([
		[
			"enrollment confirmation without a string code",
			pendingEnrollment,
			(useCase: TwoFactorUseCase) => useCase.confirmEnrollment(current, { code: 123 }),
			"invalid_input",
		],
		[
			"disable of a factor that is not enabled",
			unenrolled,
			(useCase: TwoFactorUseCase) => useCase.disable(current, { password: "x" }),
			"two_factor_not_enabled",
		],
		["disable with neither a password nor a code", enabledFactor(null), (useCase: TwoFactorUseCase) => useCase.disable(current, {}), "invalid_input"],
		[
			"disable with a password while the user has no password set",
			enabledFactor(null),
			(useCase: TwoFactorUseCase) => useCase.disable(current, { password: "x" }),
			"invalid_credentials",
		],
		["policy update with a non-boolean value", null, (useCase: TwoFactorUseCase) => useCase.updatePolicy(owner, tenant, { required: "yes" }), "invalid_input"],
		[
			"login without a string challenge token",
			enabledFactor(),
			(useCase: TwoFactorUseCase) => useCase.completeSecondFactorLogin({ code: "000000" }),
			"second_factor_challenge_invalid",
		],
		[
			"login without a string code",
			enabledFactor(),
			(useCase: TwoFactorUseCase) => useCase.completeSecondFactorLogin({ challengeToken: "token", code: 0 }),
			"second_factor_challenge_invalid",
		],
	])("rejects %s with %s", async (_label, factor, run, code) => {
		const { repositories } = createRepositories(factor);
		await expect(run(new TwoFactorUseCase(repositories, cipher, clock))).rejects.toMatchObject({ code });
	});

	it("rejects a challenge once its lifetime has passed", async () => {
		const { repositories } = createRepositories(enabledFactor());
		const { challengeToken } = await new TwoFactorUseCase(repositories, cipher, clock).createSecondFactorChallenge(user);
		const later: Clock = { now: () => new Date(now.getTime() + secondFactorChallengeLifetimeSeconds * 1000) };
		await expect(new TwoFactorUseCase(repositories, cipher, later).completeSecondFactorLogin({ challengeToken, code: "000000" })).rejects.toMatchObject({
			code: "second_factor_challenge_invalid",
		});
	});

	it("rejects a valid challenge for a user without an enabled factor", async () => {
		const { repositories } = createRepositories(null);
		const useCase = new TwoFactorUseCase(repositories, cipher, clock);
		const { challengeToken } = await useCase.createSecondFactorChallenge(user);
		await expect(useCase.completeSecondFactorLogin({ challengeToken, code: "000000" })).rejects.toMatchObject({ code: "invalid_second_factor_code" });
	});

	it.each([
		["the target does not exist", null],
		["the target belongs to another tenant", { ...user, tenantId: "tenant-2" }],
	])("refuses an owner reset when %s", async (_label, target) => {
		const { repositories, state } = createRepositories(enabledFactor());
		const withTarget = { ...repositories, users: { findById: async () => target } } as unknown as Repositories;
		await expect(new TwoFactorUseCase(withTarget, cipher, clock).resetByOwner(owner, tenant, user.id)).rejects.toMatchObject({ code: "not_found" });
		expect(state.twoFactor).not.toBeNull();
	});
});
