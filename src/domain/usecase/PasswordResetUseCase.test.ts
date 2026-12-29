import { describe, expect, it } from "vitest";
import type { AuditLog } from "../entity/AuditLog";
import type { PasswordReset } from "../entity/PasswordReset";
import type { Tenant } from "../entity/Tenant";
import { verifyPassword } from "../password/passwordHash";
import { hashSecretToken } from "../password/secretToken";
import type { Clock } from "./adapter-interface/Clock";
import type { MailMessage, MailSender } from "./adapter-interface/MailSender";
import type { PasswordResetRepository } from "./adapter-interface/PasswordResetRepository";
import type { UserWithAssignments } from "./adapter-interface/UserRepository";
import { DomainError } from "./DomainError";
import { PasswordResetUseCase } from "./PasswordResetUseCase";

const startedAt = "2026-12-29T00:00:00.000Z";
const oneHourMilliseconds = 60 * 60 * 1000;
const oldPassword = "ExampleOnlyPassword!2026";
const newPassword = "NewExamplePassword!2026";
const appOrigin = "https://app.example.com";

const activeUser: UserWithAssignments = {
	id: "user-1",
	tenantId: "tenant-example",
	name: "Reset user",
	email: "reset-user@example.com",
	passwordHash: "pbkdf2$00$00",
	isSuperAdmin: false,
	status: "active",
	consentedAt: startedAt,
	createdAt: startedAt,
	roleIds: [],
	organizationIds: [],
	viewableOrganizationIds: [],
};

const exampleTenant: Tenant = {
	id: "tenant-example",
	slug: "tenant-example",
	name: "Example tenant",
	websiteUrl: null,
	status: "active",
	notificationEmail: null,
	createdAt: startedAt,
};

const createHarness = (
	user: UserWithAssignments = activeUser,
	tenant: Tenant | null = exampleTenant,
	settings: { appOrigin: string; sender: string } = { appOrigin, sender: "no-reply@example.com" },
) => {
	const state = { now: new Date(startedAt), failMail: false };
	const clock: Clock = { now: () => state.now };
	const sent: MailMessage[] = [];
	const mailSender: MailSender = {
		send: async (message) => {
			if (state.failMail) throw new Error("E_DELIVERY_FAILED");
			sent.push(message);
		},
	};
	const users = new Map<string, UserWithAssignments>([[user.id, user]]);
	const resets: PasswordReset[] = [];
	const sessionsDeletedFor: string[] = [];
	const auditLogs: AuditLog[] = [];
	const passwordResets: PasswordResetRepository = {
		findByTokenHash: async (tokenHash) => resets.find((reset) => reset.tokenHash === tokenHash) ?? null,
		countCreatedSince: async (userId, sinceIso) => {
			await Promise.resolve();
			return resets.filter((reset) => reset.userId === userId && reset.createdAt > sinceIso).length;
		},
		issue: async (reset, supersededAt) => {
			for (const existing of resets) if (existing.userId === reset.userId && existing.usedAt === null) existing.usedAt = supersededAt;
			resets.push(reset);
		},
		complete: async (completion) => {
			const reset = resets.find((candidate) => candidate.id === completion.resetId);
			if (!reset || reset.usedAt !== null || reset.expiresAt <= completion.usedAt) return false;
			reset.usedAt = completion.usedAt;
			const user = users.get(completion.userId);
			if (user) users.set(user.id, { ...user, passwordHash: completion.passwordHash });
			sessionsDeletedFor.push(completion.userId);
			for (const other of resets) if (other.userId === completion.userId && other.usedAt === null) other.usedAt = completion.usedAt;
			auditLogs.push(completion.auditLog);
			return true;
		},
	};
	const useCase = new PasswordResetUseCase(
		{
			users: {
				findById: async (id) => users.get(id) ?? null,
				findByEmail: async (email) => [...users.values()].find((candidate) => candidate.email === email) ?? null,
			},
			tenants: { findByIdOrSlug: async () => tenant },
			auditLogs: {
				insert: async (entry) => {
					auditLogs.push(entry);
				},
			},
			passwordResets,
		},
		mailSender,
		clock,
		settings,
	);
	return {
		useCase,
		state,
		sent,
		resets,
		users,
		sessionsDeletedFor,
		auditLogs,
		advance: (milliseconds: number) => {
			state.now = new Date(state.now.getTime() + milliseconds);
		},
	};
};

const tokenFromMail = (message: MailMessage) => {
	const match = message.text.match(/\/password-reset\/([0-9a-f]{64})/);
	if (!match) throw new Error("no reset link in mail");
	return match[1];
};

const errorCodeOf = async (promise: Promise<unknown>) => {
	try {
		await promise;
	} catch (error) {
		if (error instanceof DomainError) return error.code;
		throw error;
	}
	return "no error";
};

describe("PasswordResetUseCase.request", () => {
	it("mails a link that is valid for one hour and stores only the hash of its token", async () => {
		const harness = createHarness();

		await harness.useCase.request("reset-user@example.com");

		expect(harness.sent).toHaveLength(1);
		expect(harness.sent[0]?.to).toBe("reset-user@example.com");
		const token = tokenFromMail(harness.sent[0] as MailMessage);
		expect(harness.sent[0]?.text).toContain(`${appOrigin}/password-reset/${token}`);
		expect(harness.resets).toHaveLength(1);
		expect(harness.resets[0]?.tokenHash).toBe(await hashSecretToken(token));
		expect(harness.resets[0]?.tokenHash).not.toBe(token);
		expect(harness.resets[0]?.expiresAt).toBe(new Date(Date.parse(startedAt) + oneHourMilliseconds).toISOString());
		expect(harness.resets[0]?.usedAt).toBeNull();
	});

	it("resolves without sending or storing anything for an unregistered address", async () => {
		const harness = createHarness();

		await expect(harness.useCase.request("nobody@example.com")).resolves.toBeUndefined();

		expect(harness.sent).toHaveLength(0);
		expect(harness.resets).toHaveLength(0);
	});

	it.each([
		{ name: "an invited user without a password", user: { ...activeUser, status: "invited" as const, passwordHash: null } },
		{ name: "a disabled user", user: { ...activeUser, status: "disabled" as const } },
		{ name: "a user outside any tenant", user: { ...activeUser, tenantId: null } },
	])("sends nothing to $name", async ({ user }) => {
		const harness = createHarness(user);

		await harness.useCase.request(user.email);

		expect(harness.sent).toHaveLength(0);
		expect(harness.resets).toHaveLength(0);
	});

	it("sends nothing when the tenant is suspended", async () => {
		const harness = createHarness(activeUser, { ...exampleTenant, status: "suspended" });

		await harness.useCase.request(activeUser.email);

		expect(harness.sent).toHaveLength(0);
	});

	it("sends at most three links per hour and sends again after the window", async () => {
		const harness = createHarness();

		for (let attempt = 0; attempt < 4; attempt += 1) await harness.useCase.request(activeUser.email);
		expect(harness.sent).toHaveLength(3);
		expect(harness.resets).toHaveLength(3);

		harness.advance(oneHourMilliseconds + 1000);
		await harness.useCase.request(activeUser.email);
		expect(harness.sent).toHaveLength(4);
	});

	it("never sends more than three links when requests for one user run at the same time", async () => {
		const harness = createHarness();

		await Promise.all(Array.from({ length: 5 }, () => harness.useCase.request(activeUser.email)));
		expect(harness.sent).toHaveLength(3);
		expect(harness.resets).toHaveLength(3);
	});

	it("makes an earlier link unusable when a new link is issued", async () => {
		const harness = createHarness();
		await harness.useCase.request(activeUser.email);
		const firstToken = tokenFromMail(harness.sent[0] as MailMessage);
		await harness.useCase.request(activeUser.email);
		const secondToken = tokenFromMail(harness.sent[1] as MailMessage);

		expect(await errorCodeOf(harness.useCase.complete(firstToken, { password: newPassword }))).toBe("password_reset_used");
		await expect(harness.useCase.complete(secondToken, { password: newPassword })).resolves.toBeUndefined();
	});

	it("rejects instead of sending when the link origin or the sender is not configured", async () => {
		const missingOrigin = createHarness(activeUser, exampleTenant, { appOrigin: "", sender: "no-reply@example.com" });
		const missingSender = createHarness(activeUser, exampleTenant, { appOrigin, sender: "" });

		await expect(missingOrigin.useCase.request(activeUser.email)).rejects.toThrow("password reset mail settings are missing");
		await expect(missingSender.useCase.request(activeUser.email)).rejects.toThrow("password reset mail settings are missing");
		expect(missingOrigin.sent).toHaveLength(0);
		expect(missingSender.sent).toHaveLength(0);
	});

	it("propagates a mail delivery failure so the caller can report it", async () => {
		const harness = createHarness();
		harness.state.failMail = true;

		await expect(harness.useCase.request(activeUser.email)).rejects.toThrow("E_DELIVERY_FAILED");
	});
});

describe("PasswordResetUseCase.complete", () => {
	it("sets the new password, ends every session of the user, and writes an audit log", async () => {
		const harness = createHarness();
		await harness.useCase.request(activeUser.email);
		const token = tokenFromMail(harness.sent[0] as MailMessage);

		await harness.useCase.complete(token, { password: newPassword });

		const updated = harness.users.get(activeUser.id);
		expect(updated?.passwordHash).not.toBe(activeUser.passwordHash);
		expect(await verifyPassword(newPassword, updated?.passwordHash ?? "")).toBe(true);
		expect(await verifyPassword(oldPassword, updated?.passwordHash ?? "")).toBe(false);
		expect(harness.sessionsDeletedFor).toEqual([activeUser.id]);
		expect(harness.auditLogs.map((entry) => [entry.action, entry.targetId, entry.actorUserId])).toEqual([
			["password_reset.requested", activeUser.id, activeUser.id],
			["password_reset.completed", activeUser.id, activeUser.id],
		]);
		expect(harness.resets[0]?.usedAt).not.toBeNull();
	});

	it.each([
		{ name: "an unknown token", token: "0".repeat(64), password: newPassword, expected: "password_reset_not_found" },
		{ name: "a password shorter than the policy", token: "", password: "short", expected: "invalid_input" },
	])("rejects $name with $expected", async ({ token, password, expected }) => {
		const harness = createHarness();

		expect(await errorCodeOf(harness.useCase.complete(token, { password }))).toBe(expected);
	});

	it("rejects a link after its one hour has passed", async () => {
		const harness = createHarness();
		await harness.useCase.request(activeUser.email);
		const token = tokenFromMail(harness.sent[0] as MailMessage);
		harness.advance(oneHourMilliseconds);

		expect(await errorCodeOf(harness.useCase.complete(token, { password: newPassword }))).toBe("password_reset_expired");
	});

	it("keeps the link usable after a rejected password, then accepts it once", async () => {
		const harness = createHarness();
		await harness.useCase.request(activeUser.email);
		const token = tokenFromMail(harness.sent[0] as MailMessage);

		expect(await errorCodeOf(harness.useCase.complete(token, { password: "short" }))).toBe("invalid_input");
		await harness.useCase.complete(token, { password: newPassword });
		expect(await errorCodeOf(harness.useCase.complete(token, { password: newPassword }))).toBe("password_reset_used");
	});

	it("lets exactly one of two simultaneous uses of the same link succeed", async () => {
		const harness = createHarness();
		await harness.useCase.request(activeUser.email);
		const token = tokenFromMail(harness.sent[0] as MailMessage);

		const results = await Promise.allSettled([
			harness.useCase.complete(token, { password: newPassword }),
			harness.useCase.complete(token, { password: newPassword }),
		]);

		expect(results.map((result) => result.status).sort()).toEqual(["fulfilled", "rejected"]);
	});
});
