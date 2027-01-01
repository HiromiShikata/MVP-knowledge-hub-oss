import type { UserTwoFactor } from "../../domain/entity/UserTwoFactor";
import type { SecondFactorAttemptReservation, UserTwoFactorRepository } from "../../domain/usecase/adapter-interface/UserTwoFactorRepository";

type UserTwoFactorRow = {
	user_id: string;
	secret_ciphertext: string | null;
	pending_secret_ciphertext: string | null;
	enabled_at: string | null;
	last_time_step: number | null;
	failed_attempt_count: number;
	locked_until: string | null;
};
export class D1UserTwoFactorRepository implements UserTwoFactorRepository {
	constructor(private readonly database: D1Database) {}
	async find(userId: string) {
		const r = await this.database.prepare("SELECT * FROM user_two_factors WHERE user_id=?").bind(userId).first<UserTwoFactorRow>();
		return r
			? {
					userId: r.user_id,
					secretCiphertext: r.secret_ciphertext,
					pendingSecretCiphertext: r.pending_secret_ciphertext,
					enabledAt: r.enabled_at,
					lastTimeStep: r.last_time_step,
					failedAttemptCount: r.failed_attempt_count,
					lockedUntil: r.locked_until,
				}
			: null;
	}
	async save(v: UserTwoFactor) {
		await this.database
			.prepare(
				"INSERT INTO user_two_factors (user_id,secret_ciphertext,pending_secret_ciphertext,enabled_at,last_time_step,failed_attempt_count,locked_until) VALUES (?,?,?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET secret_ciphertext=excluded.secret_ciphertext,pending_secret_ciphertext=excluded.pending_secret_ciphertext,enabled_at=excluded.enabled_at,last_time_step=excluded.last_time_step,failed_attempt_count=excluded.failed_attempt_count,locked_until=excluded.locked_until",
			)
			.bind(v.userId, v.secretCiphertext, v.pendingSecretCiphertext, v.enabledAt, v.lastTimeStep, v.failedAttemptCount, v.lockedUntil)
			.run();
	}
	async consumeTimeStep(userId: string, timeStep: number) {
		const r = await this.database
			.prepare("UPDATE user_two_factors SET last_time_step=? WHERE user_id=? AND (last_time_step IS NULL OR last_time_step<?)")
			.bind(timeStep, userId, timeStep)
			.run();
		return r.meta.changes === 1;
	}
	async reserveAttempt(userId: string, now: string, maximumFailures: number, lockedUntil: string): Promise<SecondFactorAttemptReservation> {
		const reserved = await this.database
			.prepare(
				"UPDATE user_two_factors SET failed_attempt_count=CASE WHEN failed_attempt_count+1>=? THEN 0 ELSE failed_attempt_count+1 END, locked_until=CASE WHEN failed_attempt_count+1>=? THEN ? ELSE locked_until END WHERE user_id=? AND (locked_until IS NULL OR locked_until<=?) RETURNING user_id",
			)
			.bind(maximumFailures, maximumFailures, lockedUntil, userId, now)
			.first<{ user_id: string }>();
		if (reserved) return { outcome: "reserved" };
		const row = await this.database.prepare("SELECT locked_until FROM user_two_factors WHERE user_id=?").bind(userId).first<{ locked_until: string | null }>();
		return row?.locked_until ? { outcome: "locked", lockedUntil: row.locked_until } : { outcome: "no_factor" };
	}
	async clearFailures(userId: string) {
		await this.database.prepare("UPDATE user_two_factors SET failed_attempt_count=0, locked_until=NULL WHERE user_id=?").bind(userId).run();
	}
	async delete(userId: string) {
		await this.database.prepare("DELETE FROM user_two_factors WHERE user_id=?").bind(userId).run();
	}
}
