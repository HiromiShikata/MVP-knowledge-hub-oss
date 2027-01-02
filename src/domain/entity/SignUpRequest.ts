export type SignUpRequest = {
	id: string;
	companyName: string;
	name: string;
	email: string;
	passwordHash: string | null;
	tokenHash: string;
	termsVersion: string;
	consentedAt: string;
	expiresAt: string;
	usedAt: string | null;
	tenantId: string | null;
	createdAt: string;
};
