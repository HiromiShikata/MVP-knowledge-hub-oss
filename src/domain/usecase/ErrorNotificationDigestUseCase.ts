import type { Clock } from "./adapter-interface/Clock";
import type { ErrorNotificationRepository, FrequentErrorCount } from "./adapter-interface/ErrorNotificationRepository";
import type { MailMessage, MailSender } from "./adapter-interface/MailSender";
import { type ErrorNotificationLogger, type ErrorNotificationSettings, escapeHtml, frequentOccurrenceThreshold, utcDay } from "./ErrorNotificationUseCase";

const millisecondsPerDay = 24 * 60 * 60_000;

const buildDigestMail = (settings: ErrorNotificationSettings, day: string, frequent: FrequentErrorCount[]): MailMessage => {
	const lines = [
		`前の日（UTC ${day}）に同じエラーが ${frequentOccurrenceThreshold} 回以上起きました。`,
		"発生元、エラーの種類、回数:",
		...frequent.map((entry) => `- 発生元: ${entry.source} / エラーの種類: ${entry.kind} / 回数: ${entry.occurrences}`),
		"",
		"エラーのメッセージ、要求の本文、認証情報は含めていません。",
	];
	const text = lines.join("\n");
	return {
		to: settings.recipient,
		from: settings.sender,
		subject: `[MVP-knowledge-hub] 前日に ${frequentOccurrenceThreshold} 回以上起きたエラー (UTC ${day})`,
		text,
		html: `<pre>${escapeHtml(text)}</pre>`,
	};
};

export class ErrorNotificationDigestUseCase {
	constructor(
		private readonly repository: ErrorNotificationRepository,
		private readonly mailSender: MailSender | null,
		private readonly clock: Clock,
		private readonly settings: ErrorNotificationSettings | null,
		private readonly logger: ErrorNotificationLogger = console,
	) {}

	async sendPending(): Promise<void> {
		if (!this.settings || !this.mailSender) {
			this.logger.error("error digest is not configured (sender or operator address); the digests were not sent");
			return;
		}
		const now = this.clock.now();
		const previousDay = utcDay(new Date(now.getTime() - millisecondsPerDay));
		const days = [...new Set([...(await this.repository.listFailedDigestDays()), previousDay])].sort();
		const failures: { day: string; error: unknown }[] = [];
		for (const day of days) {
			try {
				await this.sendDay(this.settings, this.mailSender, day, now.toISOString());
			} catch (error) {
				failures.push({ day, error });
			}
		}
		if (failures.length > 0) {
			throw new AggregateError(
				failures.map((failure) => failure.error),
				`error digest failed for: ${failures.map((failure) => failure.day).join(", ")}`,
			);
		}
	}

	private async sendDay(settings: ErrorNotificationSettings, mailSender: MailSender, day: string, now: string): Promise<void> {
		if (!(await this.repository.claimDigest({ day, now }))) return;
		let frequent: FrequentErrorCount[];
		try {
			frequent = await this.repository.listFrequentErrors({ day, minimumOccurrences: frequentOccurrenceThreshold });
		} catch (error) {
			await this.repository.markDigestFailed(day);
			throw error;
		}
		if (frequent.length === 0) {
			await this.repository.markDigestSent(day);
			return;
		}
		try {
			await mailSender.send(buildDigestMail(settings, day, frequent));
		} catch (error) {
			await this.repository.markDigestFailed(day);
			throw error;
		}
		await this.repository.markDigestSent(day);
	}
}
