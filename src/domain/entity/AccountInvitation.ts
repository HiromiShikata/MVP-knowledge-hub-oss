export type AccountInvitation = {
	id: string;
	tenantId: string;
	userId: string;
	tokenHash: string;
	issuedByUserId: string;
	expiresAt: string;
	usedAt: string | null;
	createdAt: string;
};
