export type TenantSsoConfiguration = {
	tenantId: string;
	issuer: string;
	clientId: string;
	clientSecretCiphertext: string;
	emailDomain: string;
	ssoOnly: boolean;
	updatedAt: string;
};
