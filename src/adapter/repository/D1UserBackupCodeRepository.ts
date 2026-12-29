import type { UserBackupCodeRepository } from "../../domain/usecase/adapter-interface/UserBackupCodeRepository";
export class D1UserBackupCodeRepository implements UserBackupCodeRepository {
	constructor(private readonly database: D1Database) {}
	async replaceAll(userId: string, hashes: string[], createdAt: string) {
		await this.database.prepare("DELETE FROM user_backup_codes WHERE user_id=?").bind(userId).run();
		for (const hash of hashes)
			await this.database
				.prepare("INSERT INTO user_backup_codes (user_id,code_hash,used_at,created_at) VALUES (?,?,NULL,?)")
				.bind(userId, hash, createdAt)
				.run();
	}
	async consume(userId: string, codeHash: string, usedAt: string) {
		const r = await this.database
			.prepare("UPDATE user_backup_codes SET used_at=? WHERE user_id=? AND code_hash=? AND used_at IS NULL")
			.bind(usedAt, userId, codeHash)
			.run();
		return r.meta.changes === 1;
	}
	async countUnused(userId: string) {
		const r = await this.database
			.prepare("SELECT COUNT(*) AS count FROM user_backup_codes WHERE user_id=? AND used_at IS NULL")
			.bind(userId)
			.first<{ count: number }>();
		return r?.count ?? 0;
	}
	async deleteAll(userId: string) {
		await this.database.prepare("DELETE FROM user_backup_codes WHERE user_id=?").bind(userId).run();
	}
}
