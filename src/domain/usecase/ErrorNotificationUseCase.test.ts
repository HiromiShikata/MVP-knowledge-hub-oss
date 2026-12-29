import { describe, expect, it } from "vitest";
import type { Clock } from "./adapter-interface/Clock";
import type { ErrorNotificationKey, ErrorNotificationRepository } from "./adapter-interface/ErrorNotificationRepository";
import type { MailMessage, MailSender } from "./adapter-interface/MailSender";
import { ErrorNotificationUseCase } from "./ErrorNotificationUseCase";

type Row = { fingerprint: string; day: string; state: "sending" | "sent" | "failed"; occurrences: number; claimedAt: string };

class FakeErrorNotificationRepository implements ErrorNotificationRepository {
	private readonly rows = new Map<string, Row>();

	async claim(input: ErrorNotificationKey & { now: string; staleBefore: string }): Promise<boolean> {
		const key = `${input.fingerprint}\n${input.day}`;
		const row = this.rows.get(key);
		if (!row) {
			this.rows.set(key, { fingerprint: input.fingerprint, day: input.day, state: "sending", occurrences: 1, claimedAt: input.now });
			return true;
		}
		row.occurrences += 1;
		if (row.state === "failed" || (row.state === "sending" && row.claimedAt < input.staleBefore)) {
			row.state = "sending";
			row.claimedAt = input.now;
			return true;
		}
		return false;
	}

	async markSent(key: ErrorNotificationKey): Promise<void> {
		this.setState(key, "sent");
	}

	async markFailed(key: ErrorNotificationKey): Promise<void> {
		this.setState(key, "failed");
	}

	snapshot(): Row[] {
		return [...this.rows.values()].map((row) => ({ ...row }));
	}

	private setState(key: ErrorNotificationKey, state: Row["state"]) {
		const row = this.rows.get(`${key.fingerprint}\n${key.day}`);
		if (row) row.state = state;
	}
}

class FakeMailSender implements MailSender {
	readonly sent: MailMessage[] = [];
	failNext = 0;
	hangNext = false;
	hung = 0;

	async send(message: MailMessage): Promise<void> {
		if (this.failNext > 0) {
			this.failNext -= 1;
			throw new Error("E_DELIVERY_FAILED");
		}
		if (this.hangNext) {
			this.hangNext = false;
			this.hung += 1;
			return new Promise<void>(() => {});
		}
		this.sent.push(message);
	}
}

const createClock = (iso: string) => {
	const state = { current: new Date(iso) };
	const clock: Clock = { now: () => new Date(state.current) };
	return {
		clock,
		set: (next: string) => {
			state.current = new Date(next);
		},
		advanceMinutes: (minutes: number) => {
			state.current = new Date(state.current.getTime() + minutes * 60_000);
		},
	};
};

const waitUntil = async (condition: () => boolean) => {
	for (let attempt = 0; attempt < 500 && !condition(); attempt += 1) {
		await new Promise((resolve) => setTimeout(resolve, 5));
	}
	if (!condition()) throw new Error("condition was not reached");
};

const errorWithStack = (message: string, name = "TypeError", frames = ["handleThing (/app/src/a.ts:10:5)", "main (/app/src/b.ts:3:1)"]) => {
	const error = new Error(message);
	error.name = name;
	error.stack = [`${name}: ${message}`, ...frames.map((frame) => `    at ${frame}`)].join("\n");
	return error;
};

const settings = { recipient: "ops@example.test", sender: "sender@example.test" };

const setup = (overrides: { settings?: typeof settings | null; start?: string } = {}) => {
	const time = createClock(overrides.start ?? "2026-12-28T10:00:00.000Z");
	const repository = new FakeErrorNotificationRepository();
	const mailSender = new FakeMailSender();
	const logs: string[] = [];
	const logger = {
		error: (message: string) => {
			logs.push(message);
		},
	};
	const useCase = new ErrorNotificationUseCase(repository, mailSender, time.clock, overrides.settings === undefined ? settings : overrides.settings, logger);
	return { time, repository, mailSender, logs, useCase };
};

describe("ErrorNotificationUseCase", () => {
	it("sends one mail to the operator without the error message, request body or credentials", async () => {
		const { useCase, mailSender } = setup();

		await useCase.report("api POST", errorWithStack("boom password=hunter2 token=abc123"));

		expect(mailSender.sent).toHaveLength(1);
		const [mail] = mailSender.sent;
		expect(mail.to).toBe("ops@example.test");
		expect(mail.from).toBe("sender@example.test");
		expect(mail.subject).toContain("TypeError");
		expect(mail.text).toContain("api POST");
		expect(mail.text).toContain("handleThing");
		expect(mail.html).toContain("handleThing");
		const serialized = JSON.stringify(mail);
		expect(serialized).not.toContain("hunter2");
		expect(serialized).not.toContain("abc123");
	});

	it("keeps one mail per error per UTC day and counts the later occurrences", async () => {
		const { useCase, mailSender, repository } = setup();

		await useCase.report("api GET", errorWithStack("first"));
		await useCase.report("api GET", errorWithStack("second"));
		await useCase.report("api GET", errorWithStack("third"));

		expect(mailSender.sent).toHaveLength(1);
		expect(repository.snapshot().map((row) => row.occurrences)).toEqual([3]);
	});

	it("sends again on the next UTC day", async () => {
		const { useCase, mailSender, time } = setup({ start: "2026-12-28T23:59:00.000Z" });

		await useCase.report("api GET", errorWithStack("same"));
		time.set("2026-12-29T00:01:00.000Z");
		await useCase.report("api GET", errorWithStack("same"));

		expect(mailSender.sent).toHaveLength(2);
	});

	it("sends a different error on the same day", async () => {
		const { useCase, mailSender } = setup();

		await useCase.report("api GET", errorWithStack("a", "TypeError", ["one (/app/x.ts:1:1)"]));
		await useCase.report("api GET", errorWithStack("b", "RangeError", ["two (/app/y.ts:2:2)"]));

		expect(mailSender.sent).toHaveLength(2);
	});

	it("resends the same day after the mail send failed", async () => {
		const { useCase, mailSender, logs } = setup();
		mailSender.failNext = 1;

		await expect(useCase.report("api GET", errorWithStack("flaky"))).resolves.toBeUndefined();
		expect(mailSender.sent).toHaveLength(0);
		expect(logs.some((line) => line.includes("send failed"))).toBe(true);

		await useCase.report("api GET", errorWithStack("flaky"));
		expect(mailSender.sent).toHaveLength(1);
	});

	it("sends once for simultaneous occurrences of the same error", async () => {
		const { useCase, mailSender } = setup();

		await Promise.all([1, 2, 3].map(() => useCase.report("api GET", errorWithStack("parallel"))));

		expect(mailSender.sent).toHaveLength(1);
	});

	it("reclaims a sending record that has been stuck for more than ten minutes", async () => {
		const { useCase, mailSender, time } = setup();
		mailSender.hangNext = true;

		void useCase.report("api GET", errorWithStack("stuck"));
		await waitUntil(() => mailSender.hung === 1);

		time.advanceMinutes(11);
		await useCase.report("api GET", errorWithStack("stuck"));

		expect(mailSender.sent).toHaveLength(1);
	});

	it("does not reclaim a sending record that is still fresh", async () => {
		const { useCase, mailSender, time } = setup();
		mailSender.hangNext = true;

		void useCase.report("api GET", errorWithStack("fresh"));
		await waitUntil(() => mailSender.hung === 1);
		time.advanceMinutes(9);
		await useCase.report("api GET", errorWithStack("fresh"));

		expect(mailSender.sent).toHaveLength(0);
	});

	it("drops the report and logs it when the operator recipient is not configured", async () => {
		const { useCase, mailSender, logs, repository } = setup({ settings: null });

		await expect(useCase.report("scheduled", errorWithStack("x"))).resolves.toBeUndefined();

		expect(mailSender.sent).toHaveLength(0);
		expect(repository.snapshot()).toHaveLength(0);
		expect(logs.some((line) => line.includes("not configured"))).toBe(true);
	});

	it("reports each error inside an AggregateError separately", async () => {
		const { useCase, mailSender } = setup();
		const failures = [errorWithStack("a", "TypeError", ["one (/app/x.ts:1:1)"]), errorWithStack("b", "RangeError", ["two (/app/y.ts:2:2)"])];

		await useCase.report("scheduled", new AggregateError(failures, "scheduled jobs failed"));

		expect(mailSender.sent).toHaveLength(2);
	});

	it("keeps the mail it already sent when the sent mark fails, and does not throw", async () => {
		const { useCase, mailSender, repository, logs } = setup();
		repository.markSent = async () => {
			throw new Error("D1_ERROR");
		};

		await expect(useCase.report("api GET", errorWithStack("mark"))).resolves.toBeUndefined();

		expect(mailSender.sent).toHaveLength(1);
		expect(logs.some((line) => line.includes("error notification failed"))).toBe(true);
	});

	it("reports a non-Error value by its type only", async () => {
		const { useCase, mailSender } = setup();

		await useCase.report("scheduled", "secret string");

		expect(mailSender.sent).toHaveLength(1);
		expect(JSON.stringify(mailSender.sent[0])).not.toContain("secret string");
		expect(mailSender.sent[0].subject).toContain("string");
	});
});
