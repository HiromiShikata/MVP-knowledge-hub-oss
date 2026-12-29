export type PasswordReset = {
	id: string;
	tenantId: string;
	userId: string;
	tokenHash: string;
	expiresAt: string;
	usedAt: string | null;
	createdAt: string;
};
