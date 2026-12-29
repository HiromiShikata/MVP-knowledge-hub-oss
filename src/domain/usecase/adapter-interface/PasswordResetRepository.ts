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
	// Writes the reset only while the user has fewer than `maximum` resets created since `sinceIso`, in one atomic step.
	// Returns false, writing nothing, when the limit is already reached.
	issueWithinLimit(reset: PasswordReset, supersededAt: string, sinceIso: string, maximum: number): Promise<boolean>;
	complete(completion: PasswordResetCompletion): Promise<boolean>;
}
