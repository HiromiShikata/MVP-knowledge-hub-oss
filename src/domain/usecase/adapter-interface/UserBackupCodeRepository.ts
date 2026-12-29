export interface UserBackupCodeRepository {
	replaceAll(userId: string, codeHashes: string[], createdAt: string): Promise<void>;
	consume(userId: string, codeHash: string, usedAt: string): Promise<boolean>;
	countUnused(userId: string): Promise<number>;
	deleteAll(userId: string): Promise<void>;
}
