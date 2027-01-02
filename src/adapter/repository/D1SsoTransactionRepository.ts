import type { SsoTransaction } from "../../domain/entity/SsoTransaction";
import type { SsoTransactionRepository } from "../../domain/usecase/adapter-interface/SsoTransactionRepository";

type SsoTransactionRow = {
	id: string;
	tenant_id: string;
	state_hash: string;
	browser_hash: string;
	nonce_hash: string;
	code_verifier_ciphertext: string;
	expires_at: string;
	used_at: string | null;
	consented_at: string | null;
	created_at: string;
};

export class D1SsoTransactionRepository implements SsoTransactionRepository {
	constructor(private readonly database: D1Database) {}

	async insert(transaction: SsoTransaction) {
		await this.database
			.prepare(
				"INSERT INTO sso_transactions (id,tenant_id,state_hash,browser_hash,nonce_hash,code_verifier_ciphertext,expires_at,used_at,consented_at,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
			)
			.bind(
				transaction.id,
				transaction.tenantId,
				transaction.stateHash,
				transaction.browserHash,
				transaction.nonceHash,
				transaction.codeVerifierCiphertext,
				transaction.expiresAt,
				transaction.usedAt,
				transaction.consentedAt,
				transaction.createdAt,
			)
			.run();
	}

	async findByStateHash(stateHash: string) {
		const row = await this.database.prepare("SELECT * FROM sso_transactions WHERE state_hash=?").bind(stateHash).first<SsoTransactionRow>();
		return row
			? {
					id: row.id,
					tenantId: row.tenant_id,
					stateHash: row.state_hash,
					browserHash: row.browser_hash,
					nonceHash: row.nonce_hash,
					codeVerifierCiphertext: row.code_verifier_ciphertext,
					expiresAt: row.expires_at,
					usedAt: row.used_at,
					consentedAt: row.consented_at,
					createdAt: row.created_at,
				}
			: null;
	}

	async deleteExpired(now: string) {
		await this.database.prepare("DELETE FROM sso_transactions WHERE expires_at <= ?").bind(now).run();
	}

	async markUsed(id: string, usedAt: string) {
		const result = await this.database.prepare("UPDATE sso_transactions SET used_at=? WHERE id=? AND used_at IS NULL").bind(usedAt, id).run();
		return result.meta.changes === 1;
	}
}
