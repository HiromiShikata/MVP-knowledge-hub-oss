import type { PermissionCode } from "../../entity/Permission";
import type { Role } from "../../entity/Role";

export type RoleWithPermissions = Role & { permissions: PermissionCode[] };

export interface RoleRepository {
	findById(id: string): Promise<RoleWithPermissions | null>;
	listByTenant(tenantId: string): Promise<RoleWithPermissions[]>;
	listByIds(ids: string[]): Promise<RoleWithPermissions[]>;
	insert(role: RoleWithPermissions): Promise<void>;
	update(role: RoleWithPermissions): Promise<void>;
}
