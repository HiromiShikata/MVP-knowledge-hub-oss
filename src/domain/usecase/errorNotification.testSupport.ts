import type { Clock } from "./adapter-interface/Clock";
import type { ErrorNotificationOccurrence, ErrorNotificationRepository, FrequentErrorCount } from "./adapter-interface/ErrorNotificationRepository";
import type { MailMessage, MailSender } from "./adapter-interface/MailSender";

type OccurrenceRow = { fingerprint: string; day: string; source: string; kind: string; occurrences: number };
type DigestState = "sending" | "sent" | "failed";

export class FakeErrorNotificationRepository implements ErrorNotificationRepository {
	private readonly occurrenceRows = new Map<string, OccurrenceRow>();
	private readonly digests = new Map<string, DigestState>();

	async recordOccurrence(input: ErrorNotificationOccurrence): Promise<number> {
		const key = `${input.fingerprint}\n${input.day}`;
		const row = this.occurrenceRows.get(key) ?? { ...input, occurrences: 0 };
		row.occurrences += 1;
		this.occurrenceRows.set(key, row);
		return row.occurrences;
	}

	async claimDigest(input: { day: string; now: string }): Promise<boolean> {
		const state = this.digests.get(input.day);
		if (state === undefined || state === "failed") {
			this.digests.set(input.day, "sending");
			return true;
		}
		return false;
	}

	async listFrequentErrors(input: { day: string; minimumOccurrences: number }): Promise<FrequentErrorCount[]> {
		return [...this.occurrenceRows.values()]
			.filter((row) => row.day === input.day && row.occurrences >= input.minimumOccurrences)
			.map((row) => ({ source: row.source, kind: row.kind, occurrences: row.occurrences }))
			.sort((left, right) => `${left.source}\n${left.kind}`.localeCompare(`${right.source}\n${right.kind}`));
	}

	async listFailedDigestDays(): Promise<string[]> {
		return [...this.digests.entries()]
			.filter(([, state]) => state === "failed")
			.map(([day]) => day)
			.sort();
	}

	async markDigestSent(day: string): Promise<void> {
		this.digests.set(day, "sent");
	}

	async markDigestFailed(day: string): Promise<void> {
		this.digests.set(day, "failed");
	}

	digestState(day: string): DigestState | undefined {
		return this.digests.get(day);
	}

	occurrenceCount(fingerprint: string, day: string): number {
		return this.occurrenceRows.get(`${fingerprint}\n${day}`)?.occurrences ?? 0;
	}

	rowCount(): number {
		return this.occurrenceRows.size;
	}
}

export class FakeMailSender implements MailSender {
	readonly sent: MailMessage[] = [];
	failNext = 0;

	async send(message: MailMessage): Promise<void> {
		if (this.failNext > 0) {
			this.failNext -= 1;
			throw new Error("E_DELIVERY_FAILED");
		}
		this.sent.push(message);
	}
}

export const createClock = (iso: string) => {
	const state = { current: new Date(iso) };
	const clock: Clock = { now: () => new Date(state.current) };
	return {
		clock,
		set: (next: string) => {
			state.current = new Date(next);
		},
	};
};

export const errorWithStack = (message: string, name = "TypeError", frames = ["handleThing (/app/src/a.ts:10:5)", "main (/app/src/b.ts:3:1)"]) => {
	const error = new Error(message);
	error.name = name;
	error.stack = [`${name}: ${message}`, ...frames.map((frame) => `    at ${frame}`)].join("\n");
	return error;
};

export const operatorSettings = { recipient: "ops@example.test", sender: "sender@example.test" };
