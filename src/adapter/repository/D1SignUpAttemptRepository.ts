import type { SignUpAttemptRepository } from "../../domain/usecase/adapter-interface/SignUpRepositories";

export class D1SignUpAttemptRepository implements SignUpAttemptRepository {
	constructor(private readonly database: D1Database) {}

	async countSince(keyHash: string, since: string) {
		const row = await this.database
			.prepare("SELECT count(*) AS total FROM sign_up_attempts WHERE key_hash=? AND created_at>=?")
			.bind(keyHash, since)
			.first<{ total: number }>();
		return row?.total ?? 0;
	}

	async insert(attempt: { id: string; keyHash: string; createdAt: string }) {
		await this.database
			.prepare("INSERT INTO sign_up_attempts (id,key_hash,created_at) VALUES (?,?,?)")
			.bind(attempt.id, attempt.keyHash, attempt.createdAt)
			.run();
	}

	async deleteCreatedBefore(createdBefore: string) {
		await this.database.prepare("DELETE FROM sign_up_attempts WHERE created_at < ?").bind(createdBefore).run();
	}
}
