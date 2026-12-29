export type TenantStatus = "active" | "suspended";
export type Tenant = {
	id: string;
	slug: string;
	name: string;
	websiteUrl: string | null;
	status: TenantStatus;
	notificationEmail: string | null;
	createdAt: string;
};
