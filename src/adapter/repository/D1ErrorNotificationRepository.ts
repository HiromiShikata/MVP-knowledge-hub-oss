import type {
	ErrorNotificationOccurrence,
	ErrorNotificationRepository,
	FrequentErrorCount,
} from "../../domain/usecase/adapter-interface/ErrorNotificationRepository";

export class D1ErrorNotificationRepository implements ErrorNotificationRepository {
	constructor(private readonly database: D1Database) {}

	async recordOccurrence({ fingerprint, day, source, kind }: ErrorNotificationOccurrence): Promise<number> {
		const row = await this.database
			.prepare(
				"INSERT INTO error_notifications (fingerprint,day,source,kind,occurrences) VALUES (?,?,?,?,1) ON CONFLICT(fingerprint,day) DO UPDATE SET occurrences=occurrences+1 RETURNING occurrences",
			)
			.bind(fingerprint, day, source, kind)
			.first<{ occurrences: number }>();
		if (!row) throw new Error("error notification occurrence was not recorded");
		return row.occurrences;
	}

	async claimDigest({ day, now }: { day: string; now: string }): Promise<boolean> {
		const inserted = await this.database.prepare("INSERT OR IGNORE INTO error_digests (day,state,claimed_at) VALUES (?,'sending',?)").bind(day, now).run();
		if (inserted.meta.changes === 1) return true;
		const reclaimed = await this.database.prepare("UPDATE error_digests SET state='sending', claimed_at=? WHERE day=? AND state='failed'").bind(now, day).run();
		return reclaimed.meta.changes === 1;
	}

	async listFrequentErrors({ day, minimumOccurrences }: { day: string; minimumOccurrences: number }): Promise<FrequentErrorCount[]> {
		const { results } = await this.database
			.prepare("SELECT source, kind, occurrences FROM error_notifications WHERE day=? AND occurrences>=? ORDER BY source, kind, fingerprint")
			.bind(day, minimumOccurrences)
			.all<FrequentErrorCount>();
		return results;
	}

	async listFailedDigestDays(): Promise<string[]> {
		const { results } = await this.database.prepare("SELECT day FROM error_digests WHERE state='failed' ORDER BY day").all<{ day: string }>();
		return results.map((row) => row.day);
	}

	async markDigestSent(day: string): Promise<void> {
		await this.database.prepare("UPDATE error_digests SET state='sent' WHERE day=?").bind(day).run();
	}

	async markDigestFailed(day: string): Promise<void> {
		await this.database.prepare("UPDATE error_digests SET state='failed' WHERE day=?").bind(day).run();
	}
}
