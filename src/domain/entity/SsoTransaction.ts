export type SsoTransaction = {
	id: string;
	tenantId: string;
	stateHash: string;
	browserHash: string;
	nonceHash: string;
	codeVerifierCiphertext: string;
	expiresAt: string;
	usedAt: string | null;
	consentedAt: string | null;
	createdAt: string;
};
