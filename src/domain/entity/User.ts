export type UserStatus = "invited" | "active" | "disabled";
export type User = {
	id: string;
	tenantId: string | null;
	name: string;
	email: string;
	passwordHash: string | null;
	isSuperAdmin: boolean;
	status: UserStatus;
	consentedAt: string | null;
	createdAt: string;
};
