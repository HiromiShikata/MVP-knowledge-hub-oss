import { createLocalJWKSet, type JWK, jwtVerify } from "jose";
import { isAllowedIdentityProviderUrl } from "../../domain/policy/ssoPolicy";
import type { IdTokenClaims, OpenIdProvider, OpenIdProviderMetadata } from "../../domain/usecase/adapter-interface/OpenIdProvider";
import { DomainError } from "../../domain/usecase/DomainError";

export type IdentityProviderFetch = (url: string, init: RequestInit) => Promise<Response>;

const acceptedAlgorithms = ["RS256", "ES256"];

const isJsonObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

export class JoseOpenIdProvider implements OpenIdProvider {
	constructor(private readonly fetchFunction: IdentityProviderFetch) {}

	async discover(issuer: string): Promise<OpenIdProviderMetadata> {
		if (!isAllowedIdentityProviderUrl(issuer)) throw new DomainError("sso_provider_error");
		const base = issuer.endsWith("/") ? issuer : `${issuer}/`;
		const configuration = await this.getJson(new URL(".well-known/openid-configuration", base).toString());
		const { authorization_endpoint: authorizationEndpoint, token_endpoint: tokenEndpoint, jwks_uri: jwksUri } = configuration;
		if (configuration.issuer !== issuer) throw new DomainError("sso_provider_error");
		for (const endpoint of [authorizationEndpoint, tokenEndpoint, jwksUri])
			if (typeof endpoint !== "string" || !isAllowedIdentityProviderUrl(endpoint)) throw new DomainError("sso_provider_error");
		return { issuer, authorizationEndpoint: authorizationEndpoint as string, tokenEndpoint: tokenEndpoint as string, jwksUri: jwksUri as string };
	}

	async exchangeCode(input: {
		metadata: OpenIdProviderMetadata;
		clientId: string;
		clientSecret: string;
		code: string;
		redirectUri: string;
		codeVerifier: string;
	}): Promise<string> {
		if (!isAllowedIdentityProviderUrl(input.metadata.tokenEndpoint)) throw new DomainError("sso_provider_error");
		const body = new URLSearchParams({
			grant_type: "authorization_code",
			code: input.code,
			redirect_uri: input.redirectUri,
			client_id: input.clientId,
			client_secret: input.clientSecret,
			code_verifier: input.codeVerifier,
		});
		const response = await this.fetch(input.metadata.tokenEndpoint, {
			method: "POST",
			redirect: "manual",
			headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
			body,
		});
		if (!response.ok) throw new DomainError("sso_token_invalid");
		const tokenResponse = await response.json().catch(() => null);
		if (!isJsonObject(tokenResponse) || typeof tokenResponse.id_token !== "string") throw new DomainError("sso_token_invalid");
		return tokenResponse.id_token;
	}

	async verifyIdToken(input: { metadata: OpenIdProviderMetadata; clientId: string; idToken: string; now: Date }): Promise<IdTokenClaims> {
		const jwks = await this.getJson(input.metadata.jwksUri);
		if (!Array.isArray(jwks.keys)) throw new DomainError("sso_provider_error");
		try {
			const { payload } = await jwtVerify(input.idToken, createLocalJWKSet({ keys: jwks.keys as JWK[] }), {
				issuer: input.metadata.issuer,
				audience: input.clientId,
				algorithms: acceptedAlgorithms,
				currentDate: input.now,
				requiredClaims: ["iss", "aud", "exp", "sub"],
			});
			return { nonce: payload.nonce, email: payload.email, emailVerified: payload.email_verified };
		} catch (error) {
			console.warn(`SSO ID token rejected: ${error instanceof Error ? error.message : "unknown error"}`);
			throw new DomainError("sso_token_invalid");
		}
	}

	private async getJson(url: string): Promise<Record<string, unknown>> {
		if (!isAllowedIdentityProviderUrl(url)) throw new DomainError("sso_provider_error");
		const response = await this.fetch(url, { method: "GET", redirect: "manual", headers: { accept: "application/json" } });
		const body = response.ok ? await response.json().catch(() => null) : null;
		if (!isJsonObject(body)) throw new DomainError("sso_provider_error");
		return body;
	}

	private async fetch(url: string, init: RequestInit) {
		try {
			return await this.fetchFunction(url, init);
		} catch {
			throw new DomainError("sso_provider_error");
		}
	}
}
