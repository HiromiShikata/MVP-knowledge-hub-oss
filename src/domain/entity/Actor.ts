import type { PermissionCode } from "./Permission";
export type Actor = {
	userId: string;
	tenantId: string | null;
	isSuperAdmin: boolean;
	viewableOrganizationIds: string[];
	roles: { id: string; isOwner: boolean; permissions: PermissionCode[] }[];
};
