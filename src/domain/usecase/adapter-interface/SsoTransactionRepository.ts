import type { SsoTransaction } from "../../entity/SsoTransaction";

export interface SsoTransactionRepository {
	insert(transaction: SsoTransaction): Promise<void>;
	findByStateHash(stateHash: string): Promise<SsoTransaction | null>;
	markUsed(id: string, usedAt: string): Promise<boolean>;
	deleteExpired(now: string): Promise<void>;
}
