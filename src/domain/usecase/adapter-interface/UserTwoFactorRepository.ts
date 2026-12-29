import type { UserTwoFactor } from "../../entity/UserTwoFactor";
export interface UserTwoFactorRepository {
	find(userId: string): Promise<UserTwoFactor | null>;
	save(record: UserTwoFactor): Promise<void>;
	consumeTimeStep(userId: string, timeStep: number): Promise<boolean>;
	incrementFailure(userId: string, maximumFailures: number, lockedUntil: string): Promise<{ failedAttemptCount: number; lockedUntil: string | null } | null>;
	clearFailures(userId: string): Promise<void>;
	delete(userId: string): Promise<void>;
}
