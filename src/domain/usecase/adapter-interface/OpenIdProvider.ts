export type OpenIdProviderMetadata = { issuer: string; authorizationEndpoint: string; tokenEndpoint: string; jwksUri: string };

export type IdTokenClaims = { nonce: unknown; email: unknown; emailVerified: unknown };

export interface OpenIdProvider {
	discover(issuer: string): Promise<OpenIdProviderMetadata>;
	exchangeCode(input: {
		metadata: OpenIdProviderMetadata;
		clientId: string;
		clientSecret: string;
		code: string;
		redirectUri: string;
		codeVerifier: string;
	}): Promise<string>;
	verifyIdToken(input: { metadata: OpenIdProviderMetadata; clientId: string; idToken: string; now: Date }): Promise<IdTokenClaims>;
}
