import { base64url, exportJWK, generateKeyPair, type JWK, SignJWT } from "jose";

export const fakeIssuer = "https://idp.example.com";
export const fakeClientId = "example-client-id";
export const fakeClientSecret = "ExampleOnlyClientSecret!2026";
export const fakeAppOrigin = "https://app.example.com";
export const fakeRedirectUri = `${fakeAppOrigin}/api/sso/callback`;
const keyId = "example-key-1";

type IssuedCode = { nonce: string; codeChallenge: string; redirectUri: string; claims: Record<string, unknown> };

const sha256Base64url = async (value: string) => base64url.encode(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))));

export const createFakeIdentityProvider = async (now: () => Date) => {
	const signing = await generateKeyPair("RS256", { extractable: true });
	const servedJwk: JWK = { ...(await exportJWK(signing.publicKey)), kid: keyId, alg: "RS256", use: "sig" };
	const codes = new Map<string, IssuedCode>();
	const json = (body: unknown, status = 200) => Response.json(body, { status });
	const defaultClaims = (overrides: Record<string, unknown>) => {
		const issuedAt = Math.floor(now().getTime() / 1000);
		return {
			iss: fakeIssuer,
			aud: fakeClientId,
			sub: "subject-1",
			iat: issuedAt,
			exp: issuedAt + 300,
			email: "member@example.com",
			email_verified: true,
			...overrides,
		};
	};
	const signClaims = (claims: Record<string, unknown>, key: CryptoKey = signing.privateKey) =>
		new SignJWT(claims).setProtectedHeader({ alg: "RS256", kid: keyId }).sign(key);
	const tokenEndpoint = async (init: RequestInit | undefined) => {
		const form = new URLSearchParams(String(init?.body ?? ""));
		const code = form.get("code") ?? "";
		const issued = codes.get(code);
		codes.delete(code);
		if (!issued || form.get("client_id") !== fakeClientId || form.get("client_secret") !== fakeClientSecret || form.get("redirect_uri") !== issued.redirectUri)
			return json({ error: "invalid_grant" }, 400);
		if ((await sha256Base64url(form.get("code_verifier") ?? "")) !== issued.codeChallenge) return json({ error: "invalid_grant" }, 400);
		const idToken = await signClaims(defaultClaims({ nonce: issued.nonce, ...issued.claims }));
		return json({ token_type: "Bearer", access_token: "example-access-token", id_token: idToken });
	};
	const fetch = async (input: string, init?: RequestInit): Promise<Response> => {
		if (input === `${fakeIssuer}/.well-known/openid-configuration`)
			return json({
				issuer: fakeIssuer,
				authorization_endpoint: `${fakeIssuer}/authorize`,
				token_endpoint: `${fakeIssuer}/token`,
				jwks_uri: `${fakeIssuer}/jwks`,
			});
		if (input === `${fakeIssuer}/jwks`) return json({ keys: [servedJwk] });
		if (input === `${fakeIssuer}/token` && init?.method === "POST") return tokenEndpoint(init);
		return json({ error: "not_found" }, 404);
	};
	const authorize = async (authorizationUrl: string, claims: Record<string, unknown> = {}) => {
		const url = new URL(authorizationUrl);
		const code = crypto.randomUUID();
		codes.set(code, {
			nonce: url.searchParams.get("nonce") ?? "",
			codeChallenge: url.searchParams.get("code_challenge") ?? "",
			redirectUri: url.searchParams.get("redirect_uri") ?? "",
			claims,
		});
		return { code, state: url.searchParams.get("state") ?? "" };
	};
	return { fetch, authorize, defaultClaims, signClaims, privateKey: signing.privateKey };
};
