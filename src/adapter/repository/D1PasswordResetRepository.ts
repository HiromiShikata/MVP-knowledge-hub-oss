import type { PasswordReset } from "../../domain/entity/PasswordReset";
import type { PasswordResetRepository } from "../../domain/usecase/adapter-interface/PasswordResetRepository";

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

	async consume(id: string, usedAt: string, nowIso: string) {
		const result = await this.database
			.prepare("UPDATE password_resets SET used_at=? WHERE id=? AND used_at IS NULL AND expires_at>?")
			.bind(usedAt, id, nowIso)
			.run();
		return result.meta.changes === 1;
	}

	async markAllUnusedByUser(userId: string, usedAt: string) {
		await this.database.prepare("UPDATE password_resets SET used_at=? WHERE user_id=? AND used_at IS NULL").bind(usedAt, userId).run();
	}
}
