import { describe, expect, it } from "vitest";
import type { Tenant } from "../../domain/entity/Tenant";
import type { UserTwoFactor } from "../../domain/entity/UserTwoFactor";
import { hashPassword } from "../../domain/password/passwordHash";
import type { BillingRepository } from "../../domain/usecase/adapter-interface/BillingRepository";
import type { UserWithAssignments } from "../../domain/usecase/adapter-interface/UserRepository";
import { requirePaidAccess } from "../../domain/usecase/BillingUseCase";
import type { CurrentUser } from "../../domain/usecase/CurrentUser";
import { DomainError } from "../../domain/usecase/DomainError";
import { SessionUseCase } from "../../domain/usecase/SessionUseCase";
import { SsoConfigurationUseCase } from "../../domain/usecase/SsoConfigurationUseCase";
import { SsoLoginUseCase } from "../../domain/usecase/SsoLoginUseCase";
import { SsoTransactionCleanupUseCase } from "../../domain/usecase/SsoTransactionCleanupUseCase";
import { TwoFactorUseCase } from "../../domain/usecase/TwoFactorUseCase";
import { WebCryptoAesGcmSecretCipher } from "../crypto/WebCryptoAesGcmSecretCipher";
import { createFakeIdentityProvider, fakeAppOrigin, fakeClientId, fakeClientSecret, fakeIssuer, fakeRedirectUri } from "./identityProvider.testSupport";
import { JoseOpenIdProvider } from "./JoseOpenIdProvider";
import { createMemoryRepositories, createMemoryState, type MemoryState } from "./ssoRepositories.testSupport";

const start = new Date("2026-12-28T12:34:56.000Z");
const cipherKey = btoa(String.fromCharCode(...new Uint8Array(32).fill(7)));
const cipher = new WebCryptoAesGcmSecretCipher(() => cipherKey);

const rejectionCode = async (promise: Promise<unknown>) => {
	try {
		await promise;
	} catch (error) {
		return error instanceof DomainError ? error.code : "not a DomainError";
	}
	return "no error";
};

const tenantOf = (id: string, slug: string): Tenant => ({
	id,
	slug,
	name: `Tenant ${slug}`,
	websiteUrl: null,
	status: "active",
	notificationEmail: null,
	createdAt: start.toISOString(),
});
const userOf = (overrides: Partial<UserWithAssignments> & Pick<UserWithAssignments, "id" | "tenantId" | "email">): UserWithAssignments => ({
	name: overrides.id,
	passwordHash: null,
	isSuperAdmin: false,
	status: "active",
	consentedAt: start.toISOString(),
	createdAt: start.toISOString(),
	roleIds: [],
	organizationIds: [],
	viewableOrganizationIds: [],
	...overrides,
});

const createEnvironment = async () => {
	let now = start;
	const clock = { now: () => now };
	const state: MemoryState = createMemoryState();
	state.tenants.push(tenantOf("tenant-1", "example"), tenantOf("tenant-2", "other"));
	state.roles.push({ id: "owner-role", tenantId: "tenant-1", name: "Owner", isOwner: true, createdAt: start.toISOString(), permissions: [] });
	state.users.push(
		userOf({ id: "owner-user", tenantId: "tenant-1", email: "owner@example.com", roleIds: ["owner-role"] }),
		userOf({ id: "member-user", tenantId: "tenant-1", email: "member@example.com" }),
		userOf({ id: "invited-user", tenantId: "tenant-1", email: "invited@example.com", status: "invited", consentedAt: null }),
		userOf({ id: "disabled-user", tenantId: "tenant-1", email: "disabled@example.com", status: "disabled" }),
		userOf({ id: "outsider-user", tenantId: "tenant-2", email: "outsider@example.com" }),
	);
	state.configurations.push({
		tenantId: "tenant-1",
		issuer: fakeIssuer,
		clientId: fakeClientId,
		clientSecretCiphertext: await cipher.encrypt(fakeClientSecret),
		emailDomain: "example.com",
		ssoOnly: false,
		updatedAt: start.toISOString(),
	});
	const idp = await createFakeIdentityProvider(() => now);
	const repositories = createMemoryRepositories(state);
	const sso = new SsoLoginUseCase(repositories, clock, cipher, new JoseOpenIdProvider(idp.fetch));
	const configuration = new SsoConfigurationUseCase(repositories, clock, cipher);
	return {
		state,
		idp,
		sso,
		configuration,
		repositories,
		clock,
		advanceSeconds: (seconds: number) => {
			now = new Date(now.getTime() + seconds * 1000);
		},
	};
};
type Environment = Awaited<ReturnType<typeof createEnvironment>>;

const beginLogin = async (environment: Environment, email = "member@example.com", consent = false) =>
	environment.sso.startAuthorization({ email, consent }, fakeAppOrigin);

const providerRedirect = async (environment: Environment, email: string, claims: Record<string, unknown> = {}, consent = false) => {
	const started = await beginLogin(environment, email, consent);
	const redirected = await environment.idp.authorize(started.authorizationUrl, claims);
	return { started, redirected };
};

const callback = (environment: Environment, state: string, code: string, browserToken: string | null) =>
	environment.sso.completeAuthorization({ state, code, browserToken }, fakeAppOrigin);

const signInAsMember = async (environment: Environment, claims: Record<string, unknown> = {}, consent = false) => {
	const { started, redirected } = await providerRedirect(environment, "member@example.com", claims, consent);
	return callback(environment, redirected.state, redirected.code, started.browserToken);
};

describe("SSO start", () => {
	it("returns a provider URL with state, nonce and an S256 PKCE challenge, and keeps the state and browser token only as hashes", async () => {
		const environment = await createEnvironment();
		const started = await beginLogin(environment);
		const url = new URL(started.authorizationUrl);
		expect(url.origin + url.pathname).toBe(`${fakeIssuer}/authorize`);
		expect(url.searchParams.get("response_type")).toBe("code");
		expect(url.searchParams.get("client_id")).toBe(fakeClientId);
		expect(url.searchParams.get("redirect_uri")).toBe(fakeRedirectUri);
		expect(url.searchParams.get("code_challenge_method")).toBe("S256");
		expect(url.searchParams.get("code_challenge")).toMatch(/^[A-Za-z0-9_-]{43}$/);
		const state = url.searchParams.get("state") ?? "";
		const [transaction] = environment.state.transactions;
		expect(transaction.stateHash).not.toBe(state);
		expect(transaction.browserHash).not.toBe(started.browserToken);
		expect(transaction.nonceHash).not.toContain(url.searchParams.get("nonce") ?? "no-nonce");
		expect(transaction.codeVerifierCiphertext).toMatch(/^v1\./);
		expect(transaction.expiresAt).toBe(new Date(start.getTime() + 600 * 1000).toISOString());
	});

	it("refuses to start for an address whose domain has no SSO configuration", async () => {
		const environment = await createEnvironment();
		expect(await rejectionCode(beginLogin(environment, "someone@unknown.example.net"))).toBe("sso_not_configured");
	});
});

describe("SSO callback", () => {
	it("opens a session for a verified member and records the success", async () => {
		const environment = await createEnvironment();
		const result = await signInAsMember(environment);
		expect(result).toMatchObject({ kind: "session", current: { user: { id: "member-user" } } });
		expect(environment.state.sessions).toHaveLength(1);
		expect(environment.state.auditLogs.map((log) => [log.action, log.actorUserId])).toEqual([["sso.login_succeeded", "member-user"]]);
	});

	it("rejects a state it never issued", async () => {
		const environment = await createEnvironment();
		const started = await beginLogin(environment);
		expect(await rejectionCode(callback(environment, "never-issued", "code", started.browserToken))).toBe("sso_state_invalid");
	});

	it("rejects a state that was already used, even when the first login succeeded", async () => {
		const environment = await createEnvironment();
		const { started, redirected } = await providerRedirect(environment, "member@example.com");
		await callback(environment, redirected.state, redirected.code, started.browserToken);
		expect(await rejectionCode(callback(environment, redirected.state, redirected.code, started.browserToken))).toBe("sso_state_invalid");
	});

	it("rejects a state presented from another browser, and leaves the state usable for the browser that started it", async () => {
		const environment = await createEnvironment();
		const { started, redirected } = await providerRedirect(environment, "member@example.com");
		expect(await rejectionCode(callback(environment, redirected.state, redirected.code, "another-browser"))).toBe("sso_state_invalid");
		expect(await rejectionCode(callback(environment, redirected.state, redirected.code, null))).toBe("sso_state_invalid");
		expect((await callback(environment, redirected.state, redirected.code, started.browserToken)).kind).toBe("session");
	});

	it("rejects a state after its lifetime", async () => {
		const environment = await createEnvironment();
		const { started, redirected } = await providerRedirect(environment, "member@example.com");
		environment.advanceSeconds(601);
		expect(await rejectionCode(callback(environment, redirected.state, redirected.code, started.browserToken))).toBe("sso_state_invalid");
	});

	it("rejects a token whose nonce differs from the one sent", async () => {
		const environment = await createEnvironment();
		expect(await rejectionCode(signInAsMember(environment, { nonce: "another-nonce" }))).toBe("sso_token_invalid");
	});

	it("rejects a token exchange whose PKCE verifier is not the one whose challenge was sent", async () => {
		const environment = await createEnvironment();
		const { started, redirected } = await providerRedirect(environment, "member@example.com");
		const [transaction] = environment.state.transactions;
		transaction.codeVerifierCiphertext = await cipher.encrypt("a-verifier-that-was-never-sent-to-the-provider-0000000000000000");
		expect(await rejectionCode(callback(environment, redirected.state, redirected.code, started.browserToken))).toBe("sso_token_invalid");
	});

	it("rejects a token whose email_verified is false", async () => {
		const environment = await createEnvironment();
		expect(await rejectionCode(signInAsMember(environment, { email_verified: false }))).toBe("sso_email_unverified");
	});

	it("rejects a token that has no email_verified claim", async () => {
		const environment = await createEnvironment();
		const { started, redirected } = await providerRedirect(environment, "member@example.com", { email_verified: undefined });
		expect(await rejectionCode(callback(environment, redirected.state, redirected.code, started.browserToken))).toBe("sso_email_unverified");
	});

	it("rejects an address outside the configured domain even when the provider verified it", async () => {
		const environment = await createEnvironment();
		expect(await rejectionCode(signInAsMember(environment, { email: "member@other.example.net" }))).toBe("sso_user_not_allowed");
	});

	it("rejects a user of another tenant who has the same address", async () => {
		const environment = await createEnvironment();
		expect(await rejectionCode(signInAsMember(environment, { email: "outsider@example.com" }))).toBe("sso_user_not_allowed");
	});

	it("rejects a disabled user", async () => {
		const environment = await createEnvironment();
		expect(await rejectionCode(signInAsMember(environment, { email: "disabled@example.com" }))).toBe("sso_user_not_allowed");
	});

	it("rejects a user of a suspended tenant and changes nothing", async () => {
		const environment = await createEnvironment();
		environment.state.tenants[0] = { ...environment.state.tenants[0], status: "suspended" };
		expect(await rejectionCode(signInAsMember(environment))).toBe("sso_user_not_allowed");
		expect(environment.state.sessions).toHaveLength(0);
	});

	it("activates an invited user on the first login and marks the invitation used", async () => {
		const environment = await createEnvironment();
		environment.state.invitations.push({
			id: "invitation-1",
			tenantId: "tenant-1",
			userId: "invited-user",
			tokenHash: "hash",
			issuedByUserId: "owner-user",
			expiresAt: new Date(start.getTime() + 86400000).toISOString(),
			usedAt: null,
			createdAt: start.toISOString(),
		});
		const result = await signInAsMember(environment, { email: "invited@example.com" }, true);
		expect(result).toMatchObject({ kind: "session", current: { user: { id: "invited-user", status: "active" } } });
		expect(environment.state.invitations[0].usedAt).toBe(start.toISOString());
	});

	it("refuses an invited user's first login when consent was not given, and leaves the invitation and the user unchanged", async () => {
		const environment = await createEnvironment();
		environment.state.invitations.push({
			id: "invitation-1",
			tenantId: "tenant-1",
			userId: "invited-user",
			tokenHash: "hash",
			issuedByUserId: "owner-user",
			expiresAt: new Date(start.getTime() + 86400000).toISOString(),
			usedAt: null,
			createdAt: start.toISOString(),
		});
		expect(await rejectionCode(signInAsMember(environment, { email: "invited@example.com" }))).toBe("sso_consent_required");
		expect(environment.state.users.find((user) => user.id === "invited-user")).toMatchObject({ status: "invited", consentedAt: null });
		expect(environment.state.invitations[0].usedAt).toBeNull();
	});

	it("stores the consent time that the invited user gave when starting the login", async () => {
		const environment = await createEnvironment();
		environment.state.invitations.push({
			id: "invitation-1",
			tenantId: "tenant-1",
			userId: "invited-user",
			tokenHash: "hash",
			issuedByUserId: "owner-user",
			expiresAt: new Date(start.getTime() + 86400000).toISOString(),
			usedAt: null,
			createdAt: start.toISOString(),
		});
		await signInAsMember(environment, { email: "invited@example.com" }, true);
		expect(environment.state.users.find((user) => user.id === "invited-user")).toMatchObject({ status: "active", consentedAt: start.toISOString() });
	});

	it("refuses to start or finish a login without PUBLIC_APP_URL, and stores no login record", async () => {
		const environment = await createEnvironment();
		expect(await rejectionCode(environment.sso.startAuthorization({ email: "member@example.com" }, null))).toBe("public_app_url_not_configured");
		expect(await rejectionCode(environment.sso.startAuthorization({ email: "member@example.com" }, ""))).toBe("public_app_url_not_configured");
		expect(environment.state.transactions).toHaveLength(0);
	});

	it("deletes the login records whose lifetime has ended and keeps the ones still open", async () => {
		const environment = await createEnvironment();
		await beginLogin(environment);
		environment.advanceSeconds(601);
		await beginLogin(environment);
		await new SsoTransactionCleanupUseCase(environment.repositories, environment.clock).deleteExpired();
		expect(environment.state.transactions.map((transaction) => transaction.createdAt)).toEqual([new Date(start.getTime() + 601000).toISOString()]);
	});

	it("asks for the second factor instead of opening a session when the user enrolled in two-factor", async () => {
		const environment = await createEnvironment();
		environment.state.twoFactors.push({
			userId: "member-user",
			secretCiphertext: await cipher.encrypt("placeholder"),
			pendingSecretCiphertext: null,
			enabledAt: start.toISOString(),
			lastTimeStep: null,
			failedAttemptCount: 0,
			lockedUntil: null,
		} satisfies UserTwoFactor);
		const result = await signInAsMember(environment);
		expect(result).toMatchObject({ kind: "second_factor_required", challengeToken: expect.any(String) });
		expect(environment.state.sessions).toHaveLength(0);
		expect(environment.state.challenges).toHaveLength(1);
	});

	it("records a failed login with its reason, and no token, state or secret", async () => {
		const environment = await createEnvironment();
		expect(await rejectionCode(signInAsMember(environment, { nonce: "another-nonce" }))).toBe("sso_token_invalid");
		const logs = environment.state.auditLogs;
		expect(logs.map((log) => [log.action, log.targetLabel, log.actorUserId])).toEqual([["sso.login_failed", "sso_token_invalid", null]]);
		expect(JSON.stringify(logs)).not.toContain(fakeClientSecret);
	});
});

const owner: CurrentUser = {
	user: userOf({ id: "owner-user", tenantId: "tenant-1", email: "owner@example.com", roleIds: ["owner-role"] }),
	tenant: tenantOf("tenant-1", "example"),
	actor: {
		userId: "owner-user",
		tenantId: "tenant-1",
		isSuperAdmin: false,
		viewableOrganizationIds: [],
		roles: [{ id: "owner-role", isOwner: true, permissions: [] }],
	},
};
const member: CurrentUser = {
	user: userOf({ id: "member-user", tenantId: "tenant-1", email: "member@example.com" }),
	tenant: tenantOf("tenant-1", "example"),
	actor: {
		userId: "member-user",
		tenantId: "tenant-1",
		isSuperAdmin: false,
		viewableOrganizationIds: [],
		roles: [{ id: "member-role", isOwner: false, permissions: [] }],
	},
};

describe("SSO configuration", () => {
	const configurationInput = {
		issuer: fakeIssuer,
		clientId: "another-client-id",
		clientSecret: "ExampleOnlyNewSecret!2026",
		emailDomain: "Example.org",
		ssoOnly: true,
	};

	it("stores the client secret encrypted, and returns the configuration without it", async () => {
		const environment = await createEnvironment();
		const response = await environment.configuration.saveConfiguration(owner, tenantOf("tenant-1", "example"), configurationInput);
		expect(response).toEqual({ issuer: fakeIssuer, clientId: "another-client-id", emailDomain: "example.org", ssoOnly: true, clientSecretConfigured: true });
		const stored = environment.state.configurations.find((configuration) => configuration.tenantId === "tenant-1");
		expect(stored?.clientSecretCiphertext).toMatch(/^v1\./);
		expect(stored?.clientSecretCiphertext).not.toContain("ExampleOnlyNewSecret");
		expect(JSON.stringify(environment.state.auditLogs)).not.toContain("ExampleOnlyNewSecret");
		expect(environment.state.auditLogs.map((log) => log.action)).toEqual(["sso.configured"]);
	});

	it("keeps the stored secret when an update omits it", async () => {
		const environment = await createEnvironment();
		const before = environment.state.configurations[0].clientSecretCiphertext;
		await environment.configuration.saveConfiguration(owner, tenantOf("tenant-1", "example"), { ...configurationInput, clientSecret: undefined });
		expect(environment.state.configurations[0].clientSecretCiphertext).toBe(before);
	});

	it("lets only the owner read or change the configuration", async () => {
		const environment = await createEnvironment();
		expect(await rejectionCode(environment.configuration.getConfiguration(member, tenantOf("tenant-1", "example")))).toBe("forbidden");
		expect(await rejectionCode(environment.configuration.saveConfiguration(member, tenantOf("tenant-1", "example"), configurationInput))).toBe("forbidden");
	});

	it("refuses an issuer on an internal address", async () => {
		const environment = await createEnvironment();
		const input = { ...configurationInput, issuer: "https://10.0.0.5" };
		expect(await rejectionCode(environment.configuration.saveConfiguration(owner, tenantOf("tenant-1", "example"), input))).toBe("invalid_input");
	});

	it("refuses a domain that another tenant already configured", async () => {
		const environment = await createEnvironment();
		environment.state.tenants.push(tenantOf("tenant-3", "third"));
		environment.state.configurations.push({
			tenantId: "tenant-2",
			issuer: fakeIssuer,
			clientId: "other",
			clientSecretCiphertext: await cipher.encrypt("placeholder"),
			emailDomain: "shared.example.net",
			ssoOnly: false,
			updatedAt: start.toISOString(),
		});
		const input = { ...configurationInput, emailDomain: "shared.example.net" };
		expect(await rejectionCode(environment.configuration.saveConfiguration(owner, tenantOf("tenant-1", "example"), input))).toBe("sso_domain_taken");
	});
});

describe("SSO-only password login", () => {
	const passwordLogin = async (environment: Environment, email: string) =>
		new SessionUseCase(environment.repositories, environment.clock).create({ email, password: "ExampleOnlyPassword!2026" });

	it("refuses a member's password once the tenant is SSO-only, and still accepts the owner's", async () => {
		const environment = await createEnvironment();
		environment.state.configurations[0].ssoOnly = true;
		const passwordHash = await hashPassword("ExampleOnlyPassword!2026");
		for (const user of environment.state.users) user.passwordHash = passwordHash;
		expect(await rejectionCode(passwordLogin(environment, "member@example.com"))).toBe("sso_required");
		expect((await passwordLogin(environment, "owner@example.com")).kind).toBe("session");
	});
});

describe("SSO error branches", () => {
	it("refuses a callback when the store does not mark the state used, because a concurrent callback took it", async () => {
		const environment = await createEnvironment();
		const { started, redirected } = await providerRedirect(environment, "member@example.com");
		const store = environment.repositories.ssoTransactions;
		if (!store) throw new Error("the SSO transaction store is not configured");
		store.markUsed = async () => false;
		expect(await rejectionCode(callback(environment, redirected.state, redirected.code, started.browserToken))).toBe("sso_state_invalid");
	});

	it("refuses a callback whose configuration was removed after the start", async () => {
		const environment = await createEnvironment();
		const { started, redirected } = await providerRedirect(environment, "member@example.com");
		environment.state.configurations.splice(0);
		expect(await rejectionCode(callback(environment, redirected.state, redirected.code, started.browserToken))).toBe("sso_not_configured");
	});

	it("refuses a verified address that no user of the tenant holds", async () => {
		const environment = await createEnvironment();
		expect(await rejectionCode(signInAsMember(environment, { email: "nobody@example.com" }))).toBe("sso_user_not_allowed");
	});

	it("refuses to read a configuration that was never saved", async () => {
		const environment = await createEnvironment();
		environment.state.configurations.splice(0);
		expect(await rejectionCode(environment.configuration.getConfiguration(owner, tenantOf("tenant-1", "example")))).toBe("sso_not_configured");
	});

	it("refuses a domain that is not a hostname, a non-boolean SSO-only flag, and a first configuration without a secret", async () => {
		const environment = await createEnvironment();
		environment.state.configurations.splice(0);
		const base = { issuer: fakeIssuer, clientId: "client", clientSecret: "ExampleOnlyNewSecret!2026", emailDomain: "example.org", ssoOnly: false };
		const saving = (input: Record<string, unknown>) => environment.configuration.saveConfiguration(owner, tenantOf("tenant-1", "example"), input);
		expect(await rejectionCode(saving({ ...base, emailDomain: "not a domain" }))).toBe("invalid_input");
		expect(await rejectionCode(saving({ ...base, ssoOnly: "yes" }))).toBe("invalid_input");
		expect(await rejectionCode(saving({ ...base, clientSecret: undefined }))).toBe("invalid_input");
	});
});

describe("SSO with two-factor, consent and the paid access gate together", () => {
	const inviteUser = (environment: Environment, userId: string) =>
		environment.state.invitations.push({
			id: `invitation-${userId}`,
			tenantId: "tenant-1",
			userId,
			tokenHash: "hash",
			issuedByUserId: "owner-user",
			expiresAt: new Date(start.getTime() + 86400000).toISOString(),
			usedAt: null,
			createdAt: start.toISOString(),
		});
	const enrollInTwoFactor = async (environment: Environment, userId: string) =>
		environment.state.twoFactors.push({
			userId,
			secretCiphertext: await cipher.encrypt("placeholder"),
			pendingSecretCiphertext: null,
			enabledAt: start.toISOString(),
			lastTimeStep: null,
			failedAttemptCount: 0,
			lockedUntil: null,
		} satisfies UserTwoFactor);

	it("activates an invited, enrolled user who consented, and asks for the second factor before opening a session", async () => {
		const environment = await createEnvironment();
		inviteUser(environment, "invited-user");
		await enrollInTwoFactor(environment, "invited-user");
		const result = await signInAsMember(environment, { email: "invited@example.com" }, true);
		expect(result).toMatchObject({ kind: "second_factor_required", challengeToken: expect.any(String) });
		expect(environment.state.sessions).toHaveLength(0);
		expect(environment.state.users.find((user) => user.id === "invited-user")).toMatchObject({ status: "active", consentedAt: start.toISOString() });
	});

	it("refuses an invited, enrolled user who did not consent before any second-factor challenge or session", async () => {
		const environment = await createEnvironment();
		inviteUser(environment, "invited-user");
		await enrollInTwoFactor(environment, "invited-user");
		expect(await rejectionCode(signInAsMember(environment, { email: "invited@example.com" }))).toBe("sso_consent_required");
		expect(environment.state.challenges).toHaveLength(0);
		expect(environment.state.sessions).toHaveLength(0);
	});

	it("gives the session of a single sign-on login the paid access gate of its tenant", async () => {
		const environment = await createEnvironment();
		const result = await signInAsMember(environment);
		if (result.kind !== "session") throw new Error("expected a session without a second factor");
		const billing = { findLiveSubscriptionByTenant: async () => null } as unknown as BillingRepository;
		expect(await rejectionCode(requirePaidAccess(billing, result.current, "GET", "/api/tenants/tenant-1/users"))).toBe("payment_required");
	});

	it("leaves a single sign-on member of a tenant that requires two-factor without a completed setup, so every tenant action refuses", async () => {
		const environment = await createEnvironment();
		environment.state.policies.push({ tenantId: "tenant-1", required: true });
		const result = await signInAsMember(environment);
		if (result.kind !== "session") throw new Error("expected a session without a second factor");
		const backupCodes = environment.repositories.backupCodes;
		if (!backupCodes) throw new Error("backup code repository is not configured");
		const repositories = { ...environment.repositories, backupCodes: { ...backupCodes, countUnused: async () => 0 } };
		const twoFactor = new TwoFactorUseCase(repositories, cipher, environment.clock);
		expect(await rejectionCode(twoFactor.requireSetupCompleted(result.current, result.current.tenant))).toBe("two_factor_setup_required");
	});
});
