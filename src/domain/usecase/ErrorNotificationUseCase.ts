import type { Clock } from "./adapter-interface/Clock";
import type { ErrorNotificationRepository } from "./adapter-interface/ErrorNotificationRepository";
import type { MailMessage, MailSender } from "./adapter-interface/MailSender";

export type ErrorNotificationSettings = { recipient: string; sender: string };
export type ErrorNotificationLogger = { error: (message: string) => void };

export const frequentOccurrenceThreshold = 4;
const reportedOccurrenceLimit = frequentOccurrenceThreshold - 1;
const reportedFrameLimit = 5;
const fingerprintFrameLimit = 3;

const reasonOf = (error: unknown) => {
	if (error instanceof Error) {
		const code = (error as { code?: unknown }).code;
		return typeof code === "string" ? code : error.name;
	}
	return typeof error;
};

const summarize = (error: unknown) => {
	if (error instanceof Error) {
		const frames = (error.stack ?? "")
			.split("\n")
			.filter((line) => /^\s+at /.test(line))
			.map((line) => line.trim());
		return { name: error.name, frames };
	}
	return { name: `non-error (${typeof error})`, frames: [] as string[] };
};

const digest = async (text: string) => {
	const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
	return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
};

export const utcDay = (instant: Date) => instant.toISOString().slice(0, 10);

export const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);

const buildMail = (
	settings: ErrorNotificationSettings,
	source: string,
	name: string,
	frames: string[],
	occurredAt: string,
	occurrence: number,
): MailMessage => {
	const lines = [
		"予期しないエラーが発生しました。",
		`発生元: ${source}`,
		`エラーの種類: ${name}`,
		`発生時刻 (UTC): ${occurredAt}`,
		`この日の発生回数: ${occurrence}`,
		"呼び出し元 (先頭):",
		...frames.slice(0, reportedFrameLimit).map((frame) => `  ${frame}`),
		"",
		`同じエラーは UTC の同じ日の ${frequentOccurrenceThreshold} 回目以降は送らず、翌日に回数だけ集計して送ります。`,
		"エラーのメッセージ、要求の本文、認証情報は含めていません。",
	];
	const text = lines.join("\n");
	return {
		to: settings.recipient,
		from: settings.sender,
		subject: `[MVP-knowledge-hub] 予期しないエラー: ${source} / ${name}`,
		text,
		html: `<pre>${escapeHtml(text)}</pre>`,
	};
};

export class ErrorNotificationUseCase {
	constructor(
		private readonly repository: ErrorNotificationRepository,
		private readonly mailSender: MailSender | null,
		private readonly clock: Clock,
		private readonly settings: ErrorNotificationSettings | null,
		private readonly logger: ErrorNotificationLogger = console,
	) {}

	async report(source: string, error: unknown): Promise<void> {
		try {
			if (error instanceof AggregateError) {
				for (const inner of error.errors) await this.report(source, inner);
				return;
			}
			const summary = summarize(error);
			if (!this.settings || !this.mailSender) {
				this.logger.error(`error notification is not configured (sender or operator address); dropped: source=${source} name=${summary.name}`);
				return;
			}
			const fingerprint = await digest(JSON.stringify([source, summary.name, summary.frames.slice(0, fingerprintFrameLimit)]));
			const now = this.clock.now();
			const occurrence = await this.repository.recordOccurrence({ fingerprint, day: utcDay(now), source, kind: summary.name });
			if (occurrence > reportedOccurrenceLimit) return;
			try {
				await this.mailSender.send(buildMail(this.settings, source, summary.name, summary.frames, now.toISOString(), occurrence));
			} catch (sendError) {
				this.logger.error(`error notification send failed: source=${source} name=${summary.name} occurrence=${occurrence} reason=${reasonOf(sendError)}`);
			}
		} catch (recordError) {
			this.logger.error(`error notification could not be recorded: source=${source} reason=${reasonOf(recordError)}`);
		}
	}
}
