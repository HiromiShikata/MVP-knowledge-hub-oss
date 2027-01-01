import type { UserTwoFactor } from "../../entity/UserTwoFactor";
export type SecondFactorAttemptReservation = { outcome: "reserved" } | { outcome: "locked"; lockedUntil: string } | { outcome: "no_factor" };
export interface UserTwoFactorRepository {
	find(userId: string): Promise<UserTwoFactor | null>;
	save(record: UserTwoFactor): Promise<void>;
	consumeTimeStep(userId: string, timeStep: number): Promise<boolean>;
	reserveAttempt(userId: string, now: string, maximumFailures: number, lockedUntil: string): Promise<SecondFactorAttemptReservation>;
	clearFailures(userId: string): Promise<void>;
	delete(userId: string): Promise<void>;
}
