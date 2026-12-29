import type { User, UserStatus } from "../../domain/entity/User";
import type { UserAssignments, UserImportChange, UserRepository, UserWithAssignments } from "../../domain/usecase/adapter-interface/UserRepository";
import { insertInvitationStatement } from "./D1AccountInvitationRepository";

type UserRow = {
	id: string;
	tenant_id: string | null;
	name: string;
	email: string;
	password_hash: string | null;
	is_super_admin: number;
	status: UserStatus;
	consented_at: string | null;
	created_at: string;
	role_ids: string;
	organization_ids: string;
	viewable_organization_ids: string;
};

const linked = (table: string, column: string) => `(SELECT json_group_array(${column}) FROM ${table} WHERE user_id=u.id)`;

const selectUsers = `SELECT u.*, ${linked("user_roles", "role_id")} role_ids, ${linked("user_organizations", "organization_id")} organization_ids, ${linked("user_viewable_organizations", "organization_id")} viewable_organization_ids FROM users u`;

const toUser = (row: UserRow): UserWithAssignments => ({
	id: row.id,
	tenantId: row.tenant_id,
	name: row.name,
	email: row.email,
	passwordHash: row.password_hash,
	isSuperAdmin: row.is_super_admin === 1,
	status: row.status,
	consentedAt: row.consented_at,
	createdAt: row.created_at,
	roleIds: JSON.parse(row.role_ids) as string[],
	organizationIds: JSON.parse(row.organization_ids) as string[],
	viewableOrganizationIds: JSON.parse(row.viewable_organization_ids) as string[],
});

export class D1UserRepository implements UserRepository {
	constructor(private readonly database: D1Database) {}

	findById(id: string) {
		return this.first(`${selectUsers} WHERE u.id=?`, id);
	}

	findByEmail(email: string) {
		return this.first(`${selectUsers} WHERE lower(u.email)=lower(?)`, email);
	}

	async listByTenant(tenantId: string) {
		const { results } = await this.database.prepare(`${selectUsers} WHERE u.tenant_id=? ORDER BY u.created_at, u.name`).bind(tenantId).all<UserRow>();
		return results.map(toUser);
	}

	async listAll() {
		const { results } = await this.database.prepare(`${selectUsers} ORDER BY u.created_at, u.name`).all<UserRow>();
		return results.map(toUser);
	}

	async insert(user: User, assignments: UserAssignments) {
		await this.database.batch([this.insertStatement(user), ...this.assignmentStatements(user.id, assignments)]);
	}

	async update(user: User) {
		await this.updateStatement(user).run();
	}

	async replaceAssignments(userId: string, assignments: UserAssignments) {
		await this.database.batch(this.assignmentStatements(userId, assignments));
	}

	async saveImport(change: UserImportChange) {
		const statements = [
			...change.created.flatMap(({ user, assignments, invitation }) => [
				this.insertStatement(user),
				...this.assignmentStatements(user.id, assignments),
				insertInvitationStatement(this.database, invitation),
			]),
			...change.updated.flatMap(({ user, assignments }) => [this.updateStatement(user), ...this.assignmentStatements(user.id, assignments)]),
		];
		if (statements.length > 0) await this.database.batch(statements);
	}

	private async first(query: string, value: string) {
		const row = await this.database.prepare(query).bind(value).first<UserRow>();
		return row ? toUser(row) : null;
	}

	private insertStatement(user: User) {
		return this.database
			.prepare("INSERT INTO users (id,tenant_id,name,email,password_hash,is_super_admin,status,consented_at,created_at) VALUES (?,?,?,?,?,?,?,?,?)")
			.bind(user.id, user.tenantId, user.name, user.email, user.passwordHash, user.isSuperAdmin ? 1 : 0, user.status, user.consentedAt, user.createdAt);
	}

	private updateStatement(user: User) {
		return this.database
			.prepare("UPDATE users SET name=?,password_hash=?,status=?,consented_at=? WHERE id=?")
			.bind(user.name, user.passwordHash, user.status, user.consentedAt, user.id);
	}

	private assignmentStatements(userId: string, assignments: UserAssignments) {
		const replace = (table: string, column: string, ids: string[]) => [
			this.database.prepare(`DELETE FROM ${table} WHERE user_id=?`).bind(userId),
			...ids.map((id) => this.database.prepare(`INSERT INTO ${table} (user_id,${column}) VALUES (?,?)`).bind(userId, id)),
		];
		return [
			...replace("user_roles", "role_id", assignments.roleIds),
			...replace("user_organizations", "organization_id", assignments.organizationIds),
			...replace("user_viewable_organizations", "organization_id", assignments.viewableOrganizationIds),
		];
	}
}
