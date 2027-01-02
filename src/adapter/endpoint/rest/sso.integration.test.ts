import { env, SELF } from "cloudflare:test";
import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { createFakeIdentityProvider, fakeAppOrigin, fakeIssuer } from "../../sso/identityProvider.testSupport";
import { jsonRequest, responseJson, sessionCookie } from "./api.testSupport";

const tenantPath = "/api/tenants/tenant-example";
const ownerPassword = "ExampleOnlyPassword!2026";
const memberPassword = "ExampleOnlyMemberPassword!2026";
const clientSecret = "ExampleOnlyClientSecret!2026";
const configuration = { issuer: "https://idp.example.com", clientId: "example-client-id", clientSecret, emailDomain: "example.com", ssoOnly: false };

const passwordLogin = (email: string, password: string) => SELF.fetch(jsonRequest("/api/sessions", "POST", { email, password }));
const ownerCookie = async () => sessionCookie(await passwordLogin("owner@example.com", ownerPassword));
const memberCookie = async () => sessionCookie(await passwordLogin("member@example.com", memberPassword));

describe("SSO configuration REST flows", () => {
	it("lets the owner store the configuration, with the secret encrypted and absent from every response and the audit log", async () => {
		const cookie = await ownerCookie();
		const saved = await SELF.fetch(jsonRequest(`${tenantPath}/sso`, "PUT", configuration, cookie));
		expect(saved.status).toBe(200);
		expect(await responseJson(saved)).toEqual({
			issuer: configuration.issuer,
			clientId: configuration.clientId,
			emailDomain: "example.com",
			ssoOnly: false,
			clientSecretConfigured: true,
		});
		const read = await (await SELF.fetch(jsonRequest(`${tenantPath}/sso`, "GET", undefined, cookie))).text();
		expect(read).not.toContain(clientSecret);
		const row = await env.DB.prepare("SELECT client_secret_ciphertext FROM tenant_sso_configurations WHERE tenant_id = ?")
			.bind("tenant-example")
			.first<{ client_secret_ciphertext: string }>();
		expect(row?.client_secret_ciphertext).toMatch(/^v1\./);
		expect(row?.client_secret_ciphertext).not.toContain(clientSecret);
		const auditLogs = await (await SELF.fetch(jsonRequest(`${tenantPath}/audit-logs`, "GET", undefined, cookie))).text();
		expect(auditLogs).toContain("sso.configured");
		expect(auditLogs).not.toContain(clientSecret);
	});

	it("keeps the stored secret when an update omits it", async () => {
		const cookie = await ownerCookie();
		const before = await env.DB.prepare("SELECT client_secret_ciphertext FROM tenant_sso_configurations WHERE tenant_id = ?")
			.bind("tenant-example")
			.first<{ client_secret_ciphertext: string }>();
		const { clientSecret: _omitted, ...withoutSecret } = configuration;
		expect((await SELF.fetch(jsonRequest(`${tenantPath}/sso`, "PUT", withoutSecret, cookie))).status).toBe(200);
		const after = await env.DB.prepare("SELECT client_secret_ciphertext FROM tenant_sso_configurations WHERE tenant_id = ?")
			.bind("tenant-example")
			.first<{ client_secret_ciphertext: string }>();
		expect(after?.client_secret_ciphertext).toBe(before?.client_secret_ciphertext);
	});

	it("refuses a member's read and change of the configuration", async () => {
		const cookie = await memberCookie();
		expect((await SELF.fetch(jsonRequest(`${tenantPath}/sso`, "GET", undefined, cookie))).status).toBe(403);
		expect((await SELF.fetch(jsonRequest(`${tenantPath}/sso`, "PUT", configuration, cookie))).status).toBe(403);
	});

	it("refuses an unauthenticated read of the configuration", async () => {
		expect((await SELF.fetch(jsonRequest(`${tenantPath}/sso`, "GET"))).status).toBe(401);
	});

	it("refuses an issuer on an internal address", async () => {
		const cookie = await ownerCookie();
		const response = await SELF.fetch(jsonRequest(`${tenantPath}/sso`, "PUT", { ...configuration, issuer: "https://10.0.0.5" }, cookie));
		expect(response.status).toBe(400);
	});

	it("refuses a domain that another tenant already configured", async () => {
		await env.DB.batch([
			env.DB.prepare(
				"INSERT OR IGNORE INTO tenants VALUES ('tenant-other','other','Other tenant','https://other.example.net/','active',NULL,'2026-12-26T00:00:00.000Z')",
			),
			env.DB.prepare(
				"INSERT OR IGNORE INTO tenant_sso_configurations VALUES ('tenant-other','https://idp.example.net','other-client','v1.placeholder','shared.example.net',0,'2026-12-26T00:00:00.000Z')",
			),
		]);
		const cookie = await ownerCookie();
		const response = await SELF.fetch(jsonRequest(`${tenantPath}/sso`, "PUT", { ...configuration, emailDomain: "shared.example.net" }, cookie));
		expect(response.status).toBe(409);
		expect(await responseJson(response)).toMatchObject({ error: "sso_domain_taken" });
	});

	it("answers a start for an address whose domain has no SSO configuration with not found, without contacting any provider", async () => {
		const response = await SELF.fetch(jsonRequest("/api/sso/authorizations", "POST", { email: "someone@unknown.example.net" }));
		expect(response.status).toBe(404);
		expect(await responseJson(response)).toMatchObject({ error: "sso_not_configured" });
	});

	it("answers 503 naming only PUBLIC_APP_URL when a start runs without it, before contacting any provider", async () => {
		const cookie = await ownerCookie();
		expect((await SELF.fetch(jsonRequest(`${tenantPath}/sso`, "PUT", configuration, cookie))).status).toBe(200);
		const response = await SELF.fetch(jsonRequest("/api/sso/authorizations", "POST", { email: "member@example.com" }));
		expect(response.status).toBe(503);
		expect(await responseJson(response)).toEqual({ setting: "PUBLIC_APP_URL", error: "public_app_url_not_configured" });
	});

	it("refuses a callback that carries no state and no browser cookie", async () => {
		const response = await SELF.fetch(jsonRequest("/api/sso/callback?state=never-issued&code=example", "GET"));
		expect(response.status).toBe(401);
		expect(await responseJson(response)).toMatchObject({ error: "sso_state_invalid" });
	});

	it("refuses a member's password login in an SSO-only tenant, and still lets the owner sign in with a password", async () => {
		const cookie = await ownerCookie();
		expect((await SELF.fetch(jsonRequest(`${tenantPath}/sso`, "PUT", { ...configuration, ssoOnly: true }, cookie))).status).toBe(200);
		const refused = await passwordLogin("member@example.com", memberPassword);
		expect(refused.status).toBe(403);
		expect(await responseJson(refused)).toMatchObject({ error: "sso_required" });
		expect((await passwordLogin("owner@example.com", ownerPassword)).status).toBe(201);
		expect((await SELF.fetch(jsonRequest(`${tenantPath}/sso`, "PUT", configuration, cookie))).status).toBe(200);
		expect((await passwordLogin("member@example.com", memberPassword)).status).toBe(201);
	});
});

const signedPaymentFailure = (eventId: string) => {
	const payload = JSON.stringify({
		id: eventId,
		object: "event",
		type: "invoice.payment_failed",
		created: Math.floor(Date.now() / 1000) - 10,
		data: { object: { id: `in_${eventId}`, parent: { type: "subscription_details", subscription_details: { subscription: "sub_seed_example" } } } },
	});
	const timestamp = Math.floor(Date.now() / 1000);
	const signature = createHmac("sha256", "whsec_integration_test").update(`${timestamp}.${payload}`).digest("hex");
	return new Request("https://test.invalid/api/stripe/webhook", {
		method: "POST",
		headers: { "content-type": "application/json", "stripe-signature": `t=${timestamp},v1=${signature}` },
		body: payload,
	});
};

describe("SSO member and the paid access gate over REST", () => {
	it("signs a member in through the SSO callback and stops that member's business routes after a payment failure while the gate is enabled", async () => {
		const gateEnabled = env.PAID_ACCESS_GATE === "enabled";
		const idp = await createFakeIdentityProvider(() => new Date());
		const originalFetch = globalThis.fetch;
		const mutableEnv = env as unknown as { PUBLIC_APP_URL?: string };
		mutableEnv.PUBLIC_APP_URL = fakeAppOrigin;
		vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
			const target = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
			return target.startsWith(fakeIssuer) ? idp.fetch(target, init) : originalFetch(input, init);
		});
		try {
			expect((await SELF.fetch(jsonRequest(`${tenantPath}/sso`, "PUT", configuration, await ownerCookie()))).status).toBe(200);

			const started = await SELF.fetch(jsonRequest("/api/sso/authorizations", "POST", { email: "member@example.com" }));
			expect(started.status).toBe(201);
			const transactionCookie = (started.headers.get("set-cookie") ?? "").split(";", 1)[0];
			const { authorizationUrl } = await responseJson<{ authorizationUrl: string }>(started);
			const redirected = await idp.authorize(authorizationUrl);
			const callback = await SELF.fetch(
				new Request(`https://test.invalid/api/sso/callback?state=${encodeURIComponent(redirected.state)}&code=${encodeURIComponent(redirected.code)}`, {
					headers: { cookie: transactionCookie },
				}),
			);
			expect(callback.status).toBe(201);
			const memberCookie = sessionCookie(callback);

			expect((await SELF.fetch(jsonRequest("/api/me", "GET", undefined, memberCookie))).status).toBe(200);
			expect((await SELF.fetch(jsonRequest("/api/users", "GET", undefined, memberCookie))).status).not.toBe(402);

			expect((await SELF.fetch(signedPaymentFailure("evt-sso-gate-failed"))).status).toBe(200);

			const blocked = await SELF.fetch(jsonRequest("/api/users", "GET", undefined, memberCookie));
			if (gateEnabled) {
				expect(blocked.status).toBe(402);
				expect(await responseJson(blocked)).toEqual({ error: "payment_required" });
			} else expect(blocked.status).not.toBe(402);
			expect((await SELF.fetch(jsonRequest("/api/me", "GET", undefined, memberCookie))).status).toBe(200);
		} finally {
			vi.restoreAllMocks();
			mutableEnv.PUBLIC_APP_URL = undefined;
		}
	});
});
