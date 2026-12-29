import type { PermissionCode } from "../../domain/entity/Permission";
import type { RoleRepository, RoleWithPermissions } from "../../domain/usecase/adapter-interface/RoleRepository";

type RoleRow = { id: string; tenant_id: string; name: string; is_owner: number; created_at: string; permission_codes: string };

const selectRoles = "SELECT r.*, (SELECT json_group_array(permission_code) FROM role_permissions WHERE role_id=r.id) permission_codes FROM roles r";

const toRole = (row: RoleRow): RoleWithPermissions => ({
	id: row.id,
	tenantId: row.tenant_id,
	name: row.name,
	isOwner: row.is_owner === 1,
	createdAt: row.created_at,
	permissions: JSON.parse(row.permission_codes) as PermissionCode[],
});

export class D1RoleRepository implements RoleRepository {
	constructor(private readonly database: D1Database) {}

	async findById(id: string) {
		const row = await this.database.prepare(`${selectRoles} WHERE r.id=?`).bind(id).first<RoleRow>();
		return row ? toRole(row) : null;
	}

	async listByTenant(tenantId: string) {
		const { results } = await this.database
			.prepare(`${selectRoles} WHERE r.tenant_id=? ORDER BY r.is_owner DESC, r.created_at, r.name`)
			.bind(tenantId)
			.all<RoleRow>();
		return results.map(toRole);
	}

	async listByIds(ids: string[]) {
		const { results } = await this.database.prepare(`${selectRoles} WHERE r.id IN (SELECT value FROM json_each(?))`).bind(JSON.stringify(ids)).all<RoleRow>();
		return results.map(toRole);
	}

	async insert(role: RoleWithPermissions) {
		await this.database.batch([
			this.database
				.prepare("INSERT INTO roles (id,tenant_id,name,is_owner,created_at) VALUES (?,?,?,?,?)")
				.bind(role.id, role.tenantId, role.name, role.isOwner ? 1 : 0, role.createdAt),
			...this.permissionStatements(role),
		]);
	}

	async update(role: RoleWithPermissions) {
		await this.database.batch([
			this.database.prepare("UPDATE roles SET name=? WHERE id=?").bind(role.name, role.id),
			this.database.prepare("DELETE FROM role_permissions WHERE role_id=?").bind(role.id),
			...this.permissionStatements(role),
		]);
	}

	private permissionStatements(role: RoleWithPermissions) {
		return role.permissions.map((permission) =>
			this.database.prepare("INSERT INTO role_permissions (role_id,permission_code) VALUES (?,?)").bind(role.id, permission),
		);
	}
}
