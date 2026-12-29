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
	issueWithinLimit(reset: PasswordReset, supersededAt: string, sinceIso: string, maximum: number): Promise<boolean>;
	complete(completion: PasswordResetCompletion): Promise<boolean>;
}
