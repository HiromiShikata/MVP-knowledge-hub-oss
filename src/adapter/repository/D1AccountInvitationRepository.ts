import type { AccountInvitation } from "../../domain/entity/AccountInvitation";
import type { User } from "../../domain/entity/User";
import type { AccountInvitationRepository } from "../../domain/usecase/adapter-interface/AccountInvitationRepository";

type InvitationRow = {
	id: string;
	tenant_id: string;
	user_id: string;
	token_hash: string;
	issued_by_user_id: string;
	expires_at: string;
	used_at: string | null;
	created_at: string;
};

export const insertInvitationStatement = (database: D1Database, invitation: AccountInvitation) =>
	database
		.prepare("INSERT INTO account_invitations (id,tenant_id,user_id,token_hash,issued_by_user_id,expires_at,used_at,created_at) VALUES (?,?,?,?,?,?,?,?)")
		.bind(
			invitation.id,
			invitation.tenantId,
			invitation.userId,
			invitation.tokenHash,
			invitation.issuedByUserId,
			invitation.expiresAt,
			invitation.usedAt,
			invitation.createdAt,
		);

export class D1AccountInvitationRepository implements AccountInvitationRepository {
	constructor(private readonly database: D1Database) {}

	async findByTokenHash(tokenHash: string) {
		const row = await this.database.prepare("SELECT * FROM account_invitations WHERE token_hash=?").bind(tokenHash).first<InvitationRow>();
		return row
			? {
					id: row.id,
					tenantId: row.tenant_id,
					userId: row.user_id,
					tokenHash: row.token_hash,
					issuedByUserId: row.issued_by_user_id,
					expiresAt: row.expires_at,
					usedAt: row.used_at,
					createdAt: row.created_at,
				}
			: null;
	}

	async insert(invitation: AccountInvitation) {
		await insertInvitationStatement(this.database, invitation).run();
	}

	async markUsed(id: string, usedAt: string) {
		const result = await this.database.prepare("UPDATE account_invitations SET used_at=? WHERE id=? AND used_at IS NULL").bind(usedAt, id).run();
		return result.meta.changes === 1;
	}

	async accept(id: string, usedAt: string, user: User) {
		const result = await this.database.batch([
			this.database
				.prepare("UPDATE account_invitations SET used_at=? WHERE id=? AND used_at IS NULL AND EXISTS (SELECT 1 FROM users WHERE id=?)")
				.bind(usedAt, id, user.id),
			this.database
				.prepare(
					"UPDATE users SET name=?,password_hash=?,status=?,consented_at=? WHERE id=? AND EXISTS (SELECT 1 FROM account_invitations WHERE id=? AND user_id=? AND used_at=?)",
				)
				.bind(user.name, user.passwordHash, user.status, user.consentedAt, user.id, id, user.id, usedAt),
		]);
		return result[0]?.meta.changes === 1 && result[1]?.meta.changes === 1;
	}

	async markAllUsedByUser(userId: string, usedAt: string) {
		await this.database.prepare("UPDATE account_invitations SET used_at=? WHERE user_id=? AND used_at IS NULL").bind(usedAt, userId).run();
	}
}
