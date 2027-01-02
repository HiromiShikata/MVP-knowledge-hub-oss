export type PasswordLoginAttemptReservation = { outcome: "reserved" } | { outcome: "locked"; lockedUntil: string };

export interface PasswordLoginAttemptRepository {
	reserveAttempt(email: string, now: string, maximumFailures: number, lockedUntil: string): Promise<PasswordLoginAttemptReservation>;
	clearFailures(email: string): Promise<void>;
}
