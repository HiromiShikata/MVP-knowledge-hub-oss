import type { ErrorNotificationKey, ErrorNotificationRepository } from "../../domain/usecase/adapter-interface/ErrorNotificationRepository";

export class D1ErrorNotificationRepository implements ErrorNotificationRepository {
	constructor(private readonly database: D1Database) {}

	async claim({ fingerprint, day, now, staleBefore }: ErrorNotificationKey & { now: string; staleBefore: string }): Promise<boolean> {
		const inserted = await this.database
			.prepare("INSERT OR IGNORE INTO error_notifications (fingerprint,day,state,occurrences,claimed_at) VALUES (?,?,'sending',1,?)")
			.bind(fingerprint, day, now)
			.run();
		if (inserted.meta.changes === 1) return true;
		const [, reclaimed] = await this.database.batch([
			this.database.prepare("UPDATE error_notifications SET occurrences=occurrences+1 WHERE fingerprint=? AND day=?").bind(fingerprint, day),
			this.database
				.prepare(
					"UPDATE error_notifications SET state='sending', claimed_at=? WHERE fingerprint=? AND day=? AND (state='failed' OR (state='sending' AND claimed_at<?))",
				)
				.bind(now, fingerprint, day, staleBefore),
		]);
		return reclaimed.meta.changes === 1;
	}

	async markSent({ fingerprint, day }: ErrorNotificationKey): Promise<void> {
		await this.database.prepare("UPDATE error_notifications SET state='sent' WHERE fingerprint=? AND day=?").bind(fingerprint, day).run();
	}

	async markFailed({ fingerprint, day }: ErrorNotificationKey): Promise<void> {
		await this.database.prepare("UPDATE error_notifications SET state='failed' WHERE fingerprint=? AND day=?").bind(fingerprint, day).run();
	}
}
