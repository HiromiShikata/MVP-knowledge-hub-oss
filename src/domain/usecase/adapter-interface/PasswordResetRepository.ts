import type { PasswordReset } from "../../entity/PasswordReset";

export interface PasswordResetRepository {
	findByTokenHash(tokenHash: string): Promise<PasswordReset | null>;
	countCreatedSince(userId: string, sinceIso: string): Promise<number>;
	issue(reset: PasswordReset, supersededAt: string): Promise<void>;
	consume(id: string, usedAt: string, nowIso: string): Promise<boolean>;
	markAllUnusedByUser(userId: string, usedAt: string): Promise<void>;
}
