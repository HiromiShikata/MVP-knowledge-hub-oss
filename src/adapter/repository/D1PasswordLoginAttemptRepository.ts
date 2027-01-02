import type { PasswordLoginAttemptRepository, PasswordLoginAttemptReservation } from "../../domain/usecase/adapter-interface/PasswordLoginAttemptRepository";

export class D1PasswordLoginAttemptRepository implements PasswordLoginAttemptRepository {
	constructor(private readonly database: D1Database) {}
	async reserveAttempt(email: string, now: string, maximumFailures: number, lockedUntil: string): Promise<PasswordLoginAttemptReservation> {
		const reserved = await this.database
			.prepare(
				"INSERT INTO password_login_attempts (email,failed_attempt_count,locked_until) VALUES (?,1,NULL) ON CONFLICT(email) DO UPDATE SET failed_attempt_count=CASE WHEN failed_attempt_count+1>=? THEN 0 ELSE failed_attempt_count+1 END, locked_until=CASE WHEN failed_attempt_count+1>=? THEN ? ELSE locked_until END WHERE locked_until IS NULL OR locked_until<=? RETURNING email",
			)
			.bind(email, maximumFailures, maximumFailures, lockedUntil, now)
			.first<{ email: string }>();
		if (reserved) return { outcome: "reserved" };
		const row = await this.database
			.prepare("SELECT locked_until FROM password_login_attempts WHERE email=?")
			.bind(email)
			.first<{ locked_until: string | null }>();
		if (!row?.locked_until) throw new Error("password login attempt was refused without a lock");
		return { outcome: "locked", lockedUntil: row.locked_until };
	}
	async clearFailures(email: string) {
		await this.database.prepare("DELETE FROM password_login_attempts WHERE email=?").bind(email).run();
	}
}
