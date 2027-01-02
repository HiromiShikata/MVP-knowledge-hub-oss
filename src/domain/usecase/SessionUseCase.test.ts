import { describe, expect, it } from "vitest";
import { hashPassword } from "../password/passwordHash";
import type { Repositories } from "./adapter-interface/Repositories";
import type { UserWithAssignments } from "./adapter-interface/UserRepository";
import { SessionUseCase } from "./SessionUseCase";

const clock = { now: () => new Date("2026-12-28T12:34:56.000Z") };
const user: UserWithAssignments = {
	id: "user-1",
	tenantId: null,
	name: "Member",
	email: "member@example.com",
	passwordHash: null,
	isSuperAdmin: false,
	status: "active" as const,
	consentedAt: null,
	createdAt: clock.now().toISOString(),
	roleIds: [],
	organizationIds: [],
	viewableOrganizationIds: [],
};

const createRepositories = (twoFactor: unknown, authenticatedUser: UserWithAssignments = user) => {
	const sessions: unknown[] = [];
	const challenges: unknown[] = [];
	const attemptsByEmail = new Map<string, { failedAttemptCount: number; lockedUntil: string | null }>();
	let storedTwoFactor = twoFactor;
	const repositories = {
		users: { findByEmail: async () => authenticatedUser, findById: async () => authenticatedUser },
		tenants: { findByIdOrSlug: async () => null },
		roles: { listByIds: async () => [] },
		organizations: { listByTenant: async () => [] },
		sessions: { insert: async (session: unknown) => void sessions.push(session) },
		twoFactors: {
			find: async () => storedTwoFactor,
			save: async (record: unknown) => {
				storedTwoFactor = record;
			},
			consumeTimeStep: async () => true,
			delete: async () => {
				storedTwoFactor = null;
			},
		},
		backupCodes: {
			replaceAll: async () => {},
			consume: async () => false,
			countUnused: async () => 0,
			deleteAll: async () => {},
		},
		twoFactorPolicies: { find: async () => null, save: async () => {} },
		secondFactorChallenges: {
			insert: async (challenge: unknown) => void challenges.push(challenge),
			findByTokenHash: async (tokenHash: string) =>
				(challenges.find((challenge) => (challenge as { tokenHash: string }).tokenHash === tokenHash) as never) ?? null,
			deleteByTokenHash: async (tokenHash: string) => {
				const challengeIndex = challenges.findIndex((challenge) => (challenge as { tokenHash: string }).tokenHash === tokenHash);
				if (challengeIndex >= 0) challenges.splice(challengeIndex, 1);
			},
		},
		passwordLoginAttempts: {
			reserveAttempt: async (email: string, now: string, maximumFailures: number, lockedUntil: string) => {
				const current = attemptsByEmail.get(email) ?? { failedAttemptCount: 0, lockedUntil: null };
				if (current.lockedUntil !== null && Date.parse(current.lockedUntil) > Date.parse(now))
					return { outcome: "locked" as const, lockedUntil: current.lockedUntil };
				const failedAttemptCount = current.failedAttemptCount + 1;
				attemptsByEmail.set(email, failedAttemptCount >= maximumFailures ? { failedAttemptCount: 0, lockedUntil } : { failedAttemptCount, lockedUntil: null });
				return { outcome: "reserved" as const };
			},
			clearFailures: async (email: string) => {
				attemptsByEmail.delete(email);
			},
		},
	};
	return { repositories: repositories as unknown as Repositories, sessions, challenges };
};

describe("SessionUseCase.create", () => {
	it("returns a second-factor challenge and creates no session for an enrolled user", async () => {
		const authenticatedUser = { ...user, passwordHash: await hashPassword("correct password") };
		const { repositories, sessions, challenges } = createRepositories({ userId: user.id, enabledAt: clock.now().toISOString() }, authenticatedUser);
		const result = await new SessionUseCase(repositories, clock).create({ email: user.email, password: "correct password" });
		expect(result).toMatchObject({ kind: "second_factor_required" });
		expect(challenges).toHaveLength(1);
		expect(sessions).toHaveLength(0);
	});

	it("keeps the password-only session branch unchanged for an unenrolled user", async () => {
		const authenticatedUser = { ...user, passwordHash: await hashPassword("correct password") };
		const { repositories, sessions } = createRepositories(null, authenticatedUser);
		const result = await new SessionUseCase(repositories, clock).create({ email: user.email, password: "correct password" });
		expect(result).toMatchObject({ kind: "session", current: expect.any(Object), token: expect.any(String) });
		expect(sessions).toHaveLength(1);
	});
});

describe("SessionUseCase.create password login attempts", () => {
	const wrongPassword = { email: user.email, password: "wrong password" };
	const correctPassword = { email: user.email, password: "correct password" };
	const authenticatedUser = async () => ({ ...user, passwordHash: await hashPassword("correct password") });

	it("rejects the correct password with a lock error after five failed attempts and creates no session", async () => {
		const { repositories, sessions } = createRepositories(null, await authenticatedUser());
		const usecase = new SessionUseCase(repositories, clock);
		for (let attempt = 0; attempt < 5; attempt += 1) await expect(usecase.create(wrongPassword)).rejects.toMatchObject({ code: "invalid_credentials" });
		await expect(usecase.create(correctPassword)).rejects.toMatchObject({ code: "password_login_locked" });
		expect(sessions).toHaveLength(0);
	});

	it("accepts the correct password again once the lock period has passed", async () => {
		const { repositories, sessions } = createRepositories(null, await authenticatedUser());
		for (let attempt = 0; attempt < 5; attempt += 1)
			await expect(new SessionUseCase(repositories, clock).create(wrongPassword)).rejects.toMatchObject({ code: "invalid_credentials" });
		const afterLock = { now: () => new Date(clock.now().getTime() + 900 * 1000) };
		const result = await new SessionUseCase(repositories, afterLock).create(correctPassword);
		expect(result).toMatchObject({ kind: "session" });
		expect(sessions).toHaveLength(1);
	});

	it("clears the failed attempts after a successful login", async () => {
		const { repositories } = createRepositories(null, await authenticatedUser());
		const usecase = new SessionUseCase(repositories, clock);
		for (let attempt = 0; attempt < 4; attempt += 1) await expect(usecase.create(wrongPassword)).rejects.toMatchObject({ code: "invalid_credentials" });
		await expect(usecase.create(correctPassword)).resolves.toMatchObject({ kind: "session" });
		for (let attempt = 0; attempt < 4; attempt += 1) await expect(usecase.create(wrongPassword)).rejects.toMatchObject({ code: "invalid_credentials" });
		await expect(usecase.create(correctPassword)).resolves.toMatchObject({ kind: "session" });
	});
});
