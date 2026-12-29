import type { PasswordReset } from "../../domain/entity/PasswordReset";
import type { PasswordResetCompletion, PasswordResetRepository } from "../../domain/usecase/adapter-interface/PasswordResetRepository";

type PasswordResetRow = {
	id: string;
	tenant_id: string;
	user_id: string;
	token_hash: string;
	expires_at: string;
	used_at: string | null;
	created_at: string;
};

export class D1PasswordResetRepository implements PasswordResetRepository {
	constructor(private readonly database: D1Database) {}

	async findByTokenHash(tokenHash: string) {
		const row = await this.database.prepare("SELECT * FROM password_resets WHERE token_hash=?").bind(tokenHash).first<PasswordResetRow>();
		return row
			? {
					id: row.id,
					tenantId: row.tenant_id,
					userId: row.user_id,
					tokenHash: row.token_hash,
					expiresAt: row.expires_at,
					usedAt: row.used_at,
					createdAt: row.created_at,
				}
			: null;
	}

	async countCreatedSince(userId: string, sinceIso: string) {
		const row = await this.database
			.prepare("SELECT COUNT(*) AS count FROM password_resets WHERE user_id=? AND created_at>?")
			.bind(userId, sinceIso)
			.first<{ count: number }>();
		return row?.count ?? 0;
	}

	async issue(reset: PasswordReset, supersededAt: string) {
		await this.database.batch([
			this.database.prepare("UPDATE password_resets SET used_at=? WHERE user_id=? AND used_at IS NULL").bind(supersededAt, reset.userId),
			this.database
				.prepare("INSERT INTO password_resets (id,tenant_id,user_id,token_hash,expires_at,used_at,created_at) VALUES (?,?,?,?,?,?,?)")
				.bind(reset.id, reset.tenantId, reset.userId, reset.tokenHash, reset.expiresAt, reset.usedAt, reset.createdAt),
		]);
	}

	// The first statement claims the reset. Every later statement runs only when that claim marked this reset as used at usedAt,
	// so a failed or already-used claim writes nothing. A failing statement rolls back the whole batch.
	async complete(completion: PasswordResetCompletion) {
		const { resetId, userId, passwordHash, usedAt, auditLog } = completion;
		const claimed = "EXISTS (SELECT 1 FROM password_resets WHERE id=? AND used_at=?)";
		const claimBinds = [resetId, usedAt];
		const result = await this.database.batch([
			this.database.prepare("UPDATE password_resets SET used_at=? WHERE id=? AND used_at IS NULL AND expires_at>?").bind(usedAt, resetId, usedAt),
			this.database.prepare(`UPDATE users SET password_hash=? WHERE id=? AND ${claimed}`).bind(passwordHash, userId, ...claimBinds),
			this.database.prepare(`DELETE FROM sessions WHERE user_id=? AND ${claimed}`).bind(userId, ...claimBinds),
			this.database.prepare(`UPDATE password_resets SET used_at=? WHERE user_id=? AND used_at IS NULL AND ${claimed}`).bind(usedAt, userId, ...claimBinds),
			this.database
				.prepare(
					`INSERT INTO audit_logs (id,tenant_id,actor_user_id,action,target_type,target_id,target_label,created_at) SELECT ?,?,?,?,?,?,?,? WHERE ${claimed}`,
				)
				.bind(
					auditLog.id,
					auditLog.tenantId,
					auditLog.actorUserId,
					auditLog.action,
					auditLog.targetType,
					auditLog.targetId,
					auditLog.targetLabel,
					auditLog.createdAt,
					...claimBinds,
				),
		]);
		return result[0]?.meta.changes === 1;
	}
}
