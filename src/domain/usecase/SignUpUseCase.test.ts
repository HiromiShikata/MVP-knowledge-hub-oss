import { describe, expect, it } from "vitest";
import type { AuditLog } from "../entity/AuditLog";
import type { Role } from "../entity/Role";
import type { SignUpRequest } from "../entity/SignUpRequest";
import type { Tenant } from "../entity/Tenant";
import type { User } from "../entity/User";
import { hashSecretToken } from "../password/secretToken";
import type { AuditLogRepository } from "./adapter-interface/AuditLogRepository";
import type { MailMessage, MailSender } from "./adapter-interface/MailSender";
import type { SignUpAttemptRepository, SignUpRepositories, SignUpRequestRepository, SignUpSettingRepository } from "./adapter-interface/SignUpRepositories";
import type { CurrentUser } from "./CurrentUser";
import { DomainError } from "./DomainError";
import { type SignUpMailSettings, SignUpUseCase } from "./SignUpUseCase";

const companyName = "サンプル株式会社";
const applicantName = "全体管理者";
const applicantEmail = "applicant@example.com";
const password = "ExampleOnlyPassword!2026";
const termsVersion = "2026-12-29";
const start = new Date("2026-12-29T00:00:00.000Z");
const day = 24 * 60 * 60 * 1000;

const validInput = { companyName, name: applicantName, email: applicantEmail, password, consent: true, termsVersion };

type Fixture = {
	repositories: SignUpRepositories;
	requests: SignUpRequest[];
	attempts: { keyHash: string; createdAt: string }[];
	settings: { isOpen: boolean };
	users: User[];
	tenants: Tenant[];
	roles: Role[];
	auditLogs: AuditLog[];
	mails: MailMessage[];
	clock: { current: Date; now(): Date };
};

const createFixture = (options: { isOpen?: boolean; registeredEmails?: string[]; failCompletion?: boolean; failSend?: boolean } = {}): Fixture => {
	const requests: SignUpRequest[] = [];
	const attempts: { keyHash: string; createdAt: string }[] = [];
	const settings = { isOpen: options.isOpen ?? false };
	const users: User[] = (options.registeredEmails ?? []).map((email) => ({
		id: `user-${email}`,
		tenantId: "tenant-existing",
		name: "既存",
		email,
		passwordHash: "pbkdf2$x$y",
		isSuperAdmin: false,
		status: "active",
		consentedAt: null,
		createdAt: start.toISOString(),
	}));
	const tenants: Tenant[] = [];
	const roles: Role[] = [];
	const auditLogs: AuditLog[] = [];
	const mails: MailMessage[] = [];
	const clock = { current: start, now: () => clock.current };
	const signUps: SignUpRequestRepository = {
		findByTokenHash: async (tokenHash) => requests.find((request) => request.tokenHash === tokenHash) ?? null,
		insert: async (request) => {
			requests.push(request);
		},
		delete: async (id) => {
			const index = requests.findIndex((request) => request.id === id);
			if (index >= 0) requests.splice(index, 1);
		},
		deleteExpiredUnconfirmed: async () => {},
		complete: async (completion) => {
			if (options.failCompletion) throw new Error("E_COMPLETION_FAILED");
			const request = requests.find((candidate) => candidate.id === completion.requestId);
			if (!request || request.usedAt !== null) return false;
			request.usedAt = completion.usedAt;
			request.passwordHash = null;
			request.tenantId = completion.tenant.id;
			tenants.push(completion.tenant);
			roles.push(completion.ownerRole);
			users.push(completion.owner);
			auditLogs.push(completion.auditLog);
			return true;
		},
	};
	const settingRepository: SignUpSettingRepository = {
		isOpen: async () => settings.isOpen,
		setOpen: async (isOpen) => {
			settings.isOpen = isOpen;
		},
	};
	const attemptRepository: SignUpAttemptRepository = {
		countSince: async (keyHash, since) => attempts.filter((attempt) => attempt.keyHash === keyHash && attempt.createdAt >= since).length,
		insert: async (attempt) => {
			attempts.push({ keyHash: attempt.keyHash, createdAt: attempt.createdAt });
		},
		deleteCreatedBefore: async () => {},
	};
	const auditRepository: AuditLogRepository = {
		insert: async (log) => {
			auditLogs.push(log);
		},
		listByTenant: async () => ({ items: [], total: 0 }),
	};
	return {
		repositories: {
			users: {
				findByEmail: async (email) => users.find((user) => user.email === email) ?? null,
			},
			signUps,
			settings: settingRepository,
			attempts: attemptRepository,
			auditLogs: auditRepository,
		},
		requests,
		attempts,
		settings,
		users,
		tenants,
		roles,
		auditLogs,
		mails,
		clock,
	};
};

const mailSettingsFor = (fixture: Fixture, failSend = false): SignUpMailSettings => ({
	sender: "sender@example.com",
	publicBaseUrl: "https://app.example.com",
	mailSender: {
		send: async (message) => {
			if (failSend) throw new Error("E_DELIVERY_FAILED");
			fixture.mails.push(message);
		},
	} satisfies MailSender,
});

const useCaseFor = (fixture: Fixture, failSend = false) => new SignUpUseCase(fixture.repositories, fixture.clock, mailSettingsFor(fixture, failSend));

const superAdmin: CurrentUser = {
	user: {
		id: "super-admin",
		tenantId: null,
		name: "全体管理者",
		email: "super-admin@example.com",
		passwordHash: null,
		isSuperAdmin: true,
		status: "active",
		consentedAt: null,
		createdAt: start.toISOString(),
	},
	actor: { userId: "super-admin", tenantId: null, isSuperAdmin: true, viewableOrganizationIds: [], roles: [] },
	tenant: null,
};

const tokenFromLastMail = (fixture: Fixture) => {
	const text = fixture.mails.at(-1)?.text ?? "";
	const match = text.match(/sign-up\/confirm\/([0-9a-f]{64})/);
	if (!match?.[1]) throw new Error("no confirmation link in the last mail");
	return match[1];
};

describe("SignUpUseCase.request while sign-up is closed", () => {
	it("rejects every request by default and sends no mail", async () => {
		const fixture = createFixture();
		await expect(useCaseFor(fixture).request(validInput, "203.0.113.1")).rejects.toMatchObject({ code: "sign_up_closed" });
		expect(fixture.requests).toHaveLength(0);
		expect(fixture.mails).toHaveLength(0);
	});
});

describe("SignUpUseCase.request input validation", () => {
	const invalidCases: { name: string; input: Record<string, unknown> }[] = [
		{ name: "consent missing", input: { ...validInput, consent: undefined } },
		{ name: "consent false", input: { ...validInput, consent: false } },
		{ name: "terms version other than the current one", input: { ...validInput, termsVersion: "1999-01-01" } },
		{ name: "password too short", input: { ...validInput, password: "short" } },
		{ name: "email without a domain part", input: { ...validInput, email: "not-an-email" } },
		{ name: "company name blank", input: { ...validInput, companyName: "   " } },
	];
	it.each(invalidCases)("rejects $name as invalid_input without storing or mailing", async ({ input }) => {
		const fixture = createFixture({ isOpen: true });
		await expect(useCaseFor(fixture).request(input, null)).rejects.toMatchObject({ code: "invalid_input" });
		expect(fixture.requests).toHaveLength(0);
		expect(fixture.mails).toHaveLength(0);
	});
});

describe("SignUpUseCase.request confirmation mail", () => {
	it("stores only the hash of the confirmation token and sends the token in the mail", async () => {
		const fixture = createFixture({ isOpen: true });
		await useCaseFor(fixture).request(validInput, null);
		const token = tokenFromLastMail(fixture);
		expect(fixture.requests).toHaveLength(1);
		expect(fixture.requests[0]?.tokenHash).toBe(await hashSecretToken(token));
		expect(JSON.stringify(fixture.requests)).not.toContain(token);
		expect(fixture.requests[0]?.termsVersion).toBe(termsVersion);
		expect(fixture.requests[0]?.consentedAt).toBe(start.toISOString());
	});

	it("sends the confirmation to the applicant address from the configured sender", async () => {
		const fixture = createFixture({ isOpen: true });
		await useCaseFor(fixture).request(validInput, null);
		expect(fixture.mails[0]?.to).toBe(applicantEmail);
		expect(fixture.mails[0]?.from).toBe("sender@example.com");
	});

	it("removes the pending request and rethrows when the confirmation cannot be sent", async () => {
		const fixture = createFixture({ isOpen: true });
		await expect(useCaseFor(fixture, true).request(validInput, null)).rejects.toThrow("E_DELIVERY_FAILED");
		expect(fixture.requests).toHaveLength(0);
		expect(fixture.mails).toHaveLength(0);
	});

	it("fails with a configuration error and stores nothing when no mail settings are given", async () => {
		const fixture = createFixture({ isOpen: true });
		const useCase = new SignUpUseCase(fixture.repositories, fixture.clock, null);
		await expect(useCase.request(validInput, null)).rejects.toThrow("sign-up mail is not configured");
		expect(fixture.requests).toHaveLength(0);
		expect(fixture.mails).toHaveLength(0);
	});
});

describe("SignUpUseCase.confirm expiry", () => {
	const cases = [
		{ name: "one millisecond before 24 hours", elapsed: day - 1, outcome: "created" },
		{ name: "exactly 24 hours", elapsed: day, outcome: "sign_up_expired" },
	] as const;
	it.each(cases)("treats the link at $name as $outcome", async ({ elapsed, outcome }) => {
		const fixture = createFixture({ isOpen: true });
		await useCaseFor(fixture).request(validInput, null);
		const token = tokenFromLastMail(fixture);
		fixture.clock.current = new Date(start.getTime() + elapsed);
		const confirm = useCaseFor(fixture).confirm(token);
		if (outcome === "created") expect((await confirm).tenant.name).toBe(companyName);
		else await expect(confirm).rejects.toMatchObject({ code: outcome });
	});
});

describe("SignUpUseCase.confirm single use and missing link", () => {
	it("accepts the link once and rejects the second use with sign_up_used", async () => {
		const fixture = createFixture({ isOpen: true });
		await useCaseFor(fixture).request(validInput, null);
		const token = tokenFromLastMail(fixture);
		await useCaseFor(fixture).confirm(token);
		await expect(useCaseFor(fixture).confirm(token)).rejects.toMatchObject({ code: "sign_up_used" });
		expect(fixture.tenants).toHaveLength(1);
	});

	it("rejects an unknown token with sign_up_not_found", async () => {
		const fixture = createFixture({ isOpen: true });
		await expect(useCaseFor(fixture).confirm("0".repeat(64))).rejects.toBeInstanceOf(DomainError);
		await expect(useCaseFor(fixture).confirm("0".repeat(64))).rejects.toMatchObject({ code: "sign_up_not_found" });
	});
});

describe("SignUpUseCase.confirm creates the tenant and the Owner", () => {
	it("creates a tenant named after the company with an Owner who has the consent time, and audits it", async () => {
		const fixture = createFixture({ isOpen: true });
		await useCaseFor(fixture).request(validInput, null);
		const result = await useCaseFor(fixture).confirm(tokenFromLastMail(fixture));
		expect(result.tenant).toMatchObject({ name: companyName });
		const owner = fixture.users.find((user) => user.email === applicantEmail);
		expect(owner).toMatchObject({ name: applicantName, status: "active", tenantId: result.tenant.id, consentedAt: start.toISOString() });
		expect(fixture.roles).toEqual([expect.objectContaining({ tenantId: result.tenant.id, isOwner: true })]);
		expect(fixture.auditLogs).toEqual([expect.objectContaining({ tenantId: result.tenant.id, actorUserId: owner?.id, action: "tenant.created" })]);
	});

	it("keeps the request usable and creates nothing when completion fails", async () => {
		const fixture = createFixture({ isOpen: true, failCompletion: true });
		await useCaseFor(fixture).request(validInput, null);
		const token = tokenFromLastMail(fixture);
		await expect(useCaseFor(fixture).confirm(token)).rejects.toThrow("E_COMPLETION_FAILED");
		expect(fixture.requests[0]?.usedAt).toBeNull();
		expect(fixture.tenants).toHaveLength(0);
		expect(fixture.users).toHaveLength(0);
	});

	it("rejects with email_taken when the address got registered after the request", async () => {
		const fixture = createFixture({ isOpen: true });
		await useCaseFor(fixture).request(validInput, null);
		const token = tokenFromLastMail(fixture);
		fixture.users.push({
			id: "late-user",
			tenantId: "tenant-existing",
			name: "後から登録",
			email: applicantEmail,
			passwordHash: "pbkdf2$x$y",
			isSuperAdmin: false,
			status: "active",
			consentedAt: null,
			createdAt: start.toISOString(),
		});
		await expect(useCaseFor(fixture).confirm(token)).rejects.toMatchObject({ code: "email_taken" });
		expect(fixture.requests[0]?.usedAt).toBeNull();
	});
});

describe("SignUpUseCase.request for a registered email", () => {
	it("returns the same result, sends a notice without a link, and stores no request", async () => {
		const fixture = createFixture({ isOpen: true, registeredEmails: [applicantEmail] });
		const result = await useCaseFor(fixture).request(validInput, null);
		expect(result).toBeUndefined();
		expect(fixture.requests).toHaveLength(0);
		expect(fixture.mails).toHaveLength(1);
		expect(fixture.mails[0]?.text).not.toMatch(/sign-up\/confirm/);
	});
});

describe("SignUpUseCase.request rate limits", () => {
	const cases = [
		{ name: "the same email", inputs: Array.from({ length: 4 }, () => validInput), client: null, mailsSent: 3 },
		{
			name: "the same client with different emails",
			inputs: Array.from({ length: 11 }, (_, index) => ({ ...validInput, email: `applicant-${index}@example.com` })),
			client: "203.0.113.7",
			mailsSent: 10,
		},
	] as const;
	it.each(cases)("sends no more than the limit for $name and still answers the same", async ({ inputs, client, mailsSent }) => {
		const fixture = createFixture({ isOpen: true });
		const useCase = useCaseFor(fixture);
		for (const input of inputs) expect(await useCase.request(input, client)).toBeUndefined();
		expect(fixture.mails).toHaveLength(mailsSent);
		expect(fixture.attempts.length).toBeGreaterThan(0);
	});
});

describe("SignUpUseCase settings", () => {
	it("refuses to read or change the setting for a user who is not a super admin", async () => {
		const fixture = createFixture();
		const notSuper: CurrentUser = { ...superAdmin, user: { ...superAdmin.user, isSuperAdmin: false }, actor: { ...superAdmin.actor, isSuperAdmin: false } };
		await expect(useCaseFor(fixture).getSettings(notSuper)).rejects.toMatchObject({ code: "forbidden" });
		await expect(useCaseFor(fixture).updateSettings(notSuper, { isOpen: true })).rejects.toMatchObject({ code: "forbidden" });
		expect(fixture.settings.isOpen).toBe(false);
	});

	it("opens and closes sign-up for a super admin and audits each change without a tenant", async () => {
		const fixture = createFixture();
		expect(await useCaseFor(fixture).getSettings(superAdmin)).toEqual({ isOpen: false });
		expect(await useCaseFor(fixture).updateSettings(superAdmin, { isOpen: true })).toEqual({ isOpen: true });
		expect(await useCaseFor(fixture).updateSettings(superAdmin, { isOpen: false })).toEqual({ isOpen: false });
		expect(fixture.auditLogs.map((log) => [log.action, log.tenantId])).toEqual([
			["sign_up.opened", null],
			["sign_up.closed", null],
		]);
	});

	it("rejects a value that is not a boolean", async () => {
		const fixture = createFixture();
		await expect(useCaseFor(fixture).updateSettings(superAdmin, { isOpen: "yes" })).rejects.toMatchObject({ code: "invalid_input" });
	});
});
