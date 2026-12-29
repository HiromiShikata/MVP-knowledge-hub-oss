import type { AuditLog } from "../../entity/AuditLog";
import type { PasswordReset } from "../../entity/PasswordReset";

export type PasswordResetCompletion = {
	resetId: string;
	userId: string;
	passwordHash: string;
	usedAt: string;
	auditLog: AuditLog;
};

export interface PasswordResetRepository {
	findByTokenHash(tokenHash: string): Promise<PasswordReset | null>;
	countCreatedSince(userId: string, sinceIso: string): Promise<number>;
	issue(reset: PasswordReset, supersededAt: string): Promise<void>;
	complete(completion: PasswordResetCompletion): Promise<boolean>;
}
