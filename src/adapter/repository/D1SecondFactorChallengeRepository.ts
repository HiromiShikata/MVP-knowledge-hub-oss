import type { SecondFactorChallenge } from "../../domain/entity/SecondFactorChallenge";
import type { SecondFactorChallengeRepository } from "../../domain/usecase/adapter-interface/SecondFactorChallengeRepository";

type SecondFactorChallengeRow = { id: string; user_id: string; token_hash: string; expires_at: string; created_at: string };
export class D1SecondFactorChallengeRepository implements SecondFactorChallengeRepository {
	constructor(private readonly database: D1Database) {}
	async insert(v: SecondFactorChallenge) {
		await this.database
			.prepare("INSERT INTO second_factor_challenges (id,user_id,token_hash,expires_at,created_at) VALUES (?,?,?,?,?)")
			.bind(v.id, v.userId, v.tokenHash, v.expiresAt, v.createdAt)
			.run();
	}
	async findByTokenHash(hash: string) {
		const r = await this.database.prepare("SELECT * FROM second_factor_challenges WHERE token_hash=?").bind(hash).first<SecondFactorChallengeRow>();
		return r ? { id: r.id, userId: r.user_id, tokenHash: r.token_hash, expiresAt: r.expires_at, createdAt: r.created_at } : null;
	}
	async deleteByTokenHash(hash: string) {
		await this.database.prepare("DELETE FROM second_factor_challenges WHERE token_hash=?").bind(hash).run();
	}
}
