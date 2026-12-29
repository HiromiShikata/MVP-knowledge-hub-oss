export type Organization = {
	id: string;
	tenantId: string;
	name: string;
	parentOrganizationId: string | null;
	createdAt: string;
};
