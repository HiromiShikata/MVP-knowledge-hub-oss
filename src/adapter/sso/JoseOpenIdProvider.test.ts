import { base64url, generateKeyPair, SignJWT } from "jose";
import { describe, expect, it } from "vitest";
import { DomainError } from "../../domain/usecase/DomainError";
import { createFakeIdentityProvider, fakeClientId, fakeIssuer } from "./identityProvider.testSupport";
import { JoseOpenIdProvider } from "./JoseOpenIdProvider";

const now = new Date("2026-12-28T12:34:56.000Z");
const clock = () => now;
const codeOfRejection = async (promise: Promise<unknown>) => {
	try {
		await promise;
	} catch (error) {
		return error instanceof DomainError ? error.code : "not a DomainError";
	}
	return "no error";
};

describe("JoseOpenIdProvider.discover", () => {
	it("reads the endpoints of the configured issuer", async () => {
		const idp = await createFakeIdentityProvider(clock);
		const metadata = await new JoseOpenIdProvider(idp.fetch).discover(fakeIssuer);
		expect(metadata).toEqual({
			issuer: fakeIssuer,
			authorizationEndpoint: `${fakeIssuer}/authorize`,
			tokenEndpoint: `${fakeIssuer}/token`,
			jwksUri: `${fakeIssuer}/jwks`,
		});
	});

	it("refuses a discovery document whose issuer differs from the configured one", async () => {
		const idp = await createFakeIdentityProvider(clock);
		const fetchOtherIssuer = async (input: string, init?: RequestInit) => {
			if (input.endsWith("/.well-known/openid-configuration")) {
				const response = await idp.fetch(input, init);
				const body = (await response.json()) as Record<string, unknown>;
				return Response.json({ ...body, issuer: "https://other.example.com" });
			}
			return idp.fetch(input, init);
		};
		expect(await codeOfRejection(new JoseOpenIdProvider(fetchOtherIssuer).discover(fakeIssuer))).toBe("sso_provider_error");
	});

	it("refuses an issuer on an internal address without contacting it", async () => {
		const calls: string[] = [];
		const provider = new JoseOpenIdProvider(async (input: string) => {
			calls.push(input);
			return Response.json({});
		});
		expect(await codeOfRejection(provider.discover("https://10.0.0.5"))).toBe("sso_provider_error");
		expect(calls).toEqual([]);
	});

	it("refuses a redirect from the discovery URL instead of following it", async () => {
		const provider = new JoseOpenIdProvider(async () => new Response(null, { status: 302, headers: { location: "https://10.0.0.5/" } }));
		expect(await codeOfRejection(provider.discover(fakeIssuer))).toBe("sso_provider_error");
	});

	it("sends the discovery fetch with redirect set to manual", async () => {
		const redirects: (RequestRedirect | undefined)[] = [];
		const idp = await createFakeIdentityProvider(clock);
		await new JoseOpenIdProvider(async (input: string, init?: RequestInit) => {
			redirects.push(init?.redirect);
			return idp.fetch(input, init);
		}).discover(fakeIssuer);
		expect(redirects).toEqual(["manual"]);
	});
});

describe("JoseOpenIdProvider.verifyIdToken", () => {
	const verify = async (provider: JoseOpenIdProvider, idToken: string, audience = fakeClientId) =>
		provider.verifyIdToken({ metadata: await provider.discover(fakeIssuer), clientId: audience, idToken, now: clock() });

	it("returns the nonce and email claims of a token signed by the provider key", async () => {
		const idp = await createFakeIdentityProvider(clock);
		const provider = new JoseOpenIdProvider(idp.fetch);
		const idToken = await idp.signClaims(idp.defaultClaims({ nonce: "nonce-1" }));
		expect(await verify(provider, idToken)).toEqual({ nonce: "nonce-1", email: "member@example.com", emailVerified: true });
	});

	it("rejects a token signed with another key", async () => {
		const idp = await createFakeIdentityProvider(clock);
		const other = await generateKeyPair("RS256", { extractable: true });
		const forged = await idp.signClaims(idp.defaultClaims({ nonce: "nonce-1" }), other.privateKey);
		expect(await codeOfRejection(verify(new JoseOpenIdProvider(idp.fetch), forged))).toBe("sso_token_invalid");
	});

	it("rejects an unsigned token whose header says alg none", async () => {
		const idp = await createFakeIdentityProvider(clock);
		const encode = (value: unknown) => base64url.encode(new TextEncoder().encode(JSON.stringify(value)));
		const unsigned = `${encode({ alg: "none" })}.${encode(idp.defaultClaims({ nonce: "nonce-1" }))}.`;
		expect(await codeOfRejection(verify(new JoseOpenIdProvider(idp.fetch), unsigned))).toBe("sso_token_invalid");
	});

	it("rejects a token issued for another client", async () => {
		const idp = await createFakeIdentityProvider(clock);
		const token = await idp.signClaims(idp.defaultClaims({ nonce: "nonce-1", aud: "another-client" }));
		expect(await codeOfRejection(verify(new JoseOpenIdProvider(idp.fetch), token))).toBe("sso_token_invalid");
	});

	it("rejects a token from another issuer", async () => {
		const idp = await createFakeIdentityProvider(clock);
		const token = await idp.signClaims(idp.defaultClaims({ nonce: "nonce-1", iss: "https://other.example.com" }));
		expect(await codeOfRejection(verify(new JoseOpenIdProvider(idp.fetch), token))).toBe("sso_token_invalid");
	});

	it("rejects an expired token", async () => {
		const idp = await createFakeIdentityProvider(clock);
		const expired = await idp.signClaims(idp.defaultClaims({ nonce: "nonce-1", exp: Math.floor(now.getTime() / 1000) - 1 }));
		expect(await codeOfRejection(verify(new JoseOpenIdProvider(idp.fetch), expired))).toBe("sso_token_invalid");
	});

	it("rejects a token whose algorithm is outside RS256 and ES256", async () => {
		const idp = await createFakeIdentityProvider(clock);
		const hmacKey = new TextEncoder().encode("ExampleOnlyHmacKeyNotForProduction!");
		const hmacToken = await new SignJWT(idp.defaultClaims({ nonce: "nonce-1" })).setProtectedHeader({ alg: "HS256" }).sign(hmacKey);
		expect(await codeOfRejection(verify(new JoseOpenIdProvider(idp.fetch), hmacToken))).toBe("sso_token_invalid");
	});
});

describe("JoseOpenIdProvider failure branches", () => {
	it("reports a provider error when the discovery body is not a JSON object", async () => {
		const provider = new JoseOpenIdProvider(async () => new Response("<html>", { status: 200 }));
		expect(await codeOfRejection(provider.discover(fakeIssuer))).toBe("sso_provider_error");
	});

	it("reports a provider error when the JWKS has no keys", async () => {
		const idp = await createFakeIdentityProvider(clock);
		const provider = new JoseOpenIdProvider(async (input: string, init?: RequestInit) =>
			input.endsWith("/jwks") ? Response.json({}) : idp.fetch(input, init),
		);
		const metadata = await provider.discover(fakeIssuer);
		const token = await idp.signClaims(idp.defaultClaims({ nonce: "nonce-1" }));
		expect(await codeOfRejection(provider.verifyIdToken({ metadata, clientId: fakeClientId, idToken: token, now: clock() }))).toBe("sso_provider_error");
	});

	it("reports a token error when the token response carries no ID token", async () => {
		const idp = await createFakeIdentityProvider(clock);
		const provider = new JoseOpenIdProvider(async (input: string, init?: RequestInit) =>
			input.endsWith("/token") ? Response.json({ access_token: "example" }) : idp.fetch(input, init),
		);
		const metadata = await provider.discover(fakeIssuer);
		const exchange = provider.exchangeCode({
			metadata,
			clientId: fakeClientId,
			clientSecret: "x",
			code: "c",
			redirectUri: "https://app.example.com/cb",
			codeVerifier: "v",
		});
		expect(await codeOfRejection(exchange)).toBe("sso_token_invalid");
	});

	it("reports a provider error when the token endpoint cannot be reached", async () => {
		const idp = await createFakeIdentityProvider(clock);
		const provider = new JoseOpenIdProvider(async (input: string, init?: RequestInit) => {
			if (input.endsWith("/token")) throw new TypeError("network down");
			return idp.fetch(input, init);
		});
		const metadata = await provider.discover(fakeIssuer);
		const exchange = provider.exchangeCode({
			metadata,
			clientId: fakeClientId,
			clientSecret: "x",
			code: "c",
			redirectUri: "https://app.example.com/cb",
			codeVerifier: "v",
		});
		expect(await codeOfRejection(exchange)).toBe("sso_provider_error");
	});
});
