import type { Session } from "../../domain/entity/Session";
import type { SessionRepository } from "../../domain/usecase/adapter-interface/SessionRepository";

type SessionRow = { id: string; user_id: string; token_hash: string; expires_at: string; created_at: string };

export class D1SessionRepository implements SessionRepository {
	constructor(private readonly database: D1Database) {}

	async findByTokenHash(tokenHash: string) {
		const row = await this.database.prepare("SELECT * FROM sessions WHERE token_hash=?").bind(tokenHash).first<SessionRow>();
		return row ? { id: row.id, userId: row.user_id, tokenHash: row.token_hash, expiresAt: row.expires_at, createdAt: row.created_at } : null;
	}

	async insert(session: Session) {
		await this.database
			.prepare("INSERT INTO sessions (id,user_id,token_hash,expires_at,created_at) VALUES (?,?,?,?,?)")
			.bind(session.id, session.userId, session.tokenHash, session.expiresAt, session.createdAt)
			.run();
	}

	async deleteByTokenHash(tokenHash: string) {
		await this.database.prepare("DELETE FROM sessions WHERE token_hash=?").bind(tokenHash).run();
	}

	async deleteByUser(userId: string) {
		await this.database.prepare("DELETE FROM sessions WHERE user_id=?").bind(userId).run();
	}
}
