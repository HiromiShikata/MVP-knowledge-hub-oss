import { describe, expect, it } from "vitest";
import { ErrorNotificationUseCase } from "./ErrorNotificationUseCase";
import { createClock, errorWithStack, FakeErrorNotificationRepository, FakeMailSender, operatorSettings } from "./errorNotification.testSupport";

const setup = (overrides: { settings?: typeof operatorSettings | null; start?: string; mailSender?: FakeMailSender } = {}) => {
	const time = createClock(overrides.start ?? "2026-12-28T10:00:00.000Z");
	const repository = new FakeErrorNotificationRepository();
	const mailSender = overrides.mailSender ?? new FakeMailSender();
	const logs: string[] = [];
	const logger = {
		error: (message: string) => {
			logs.push(message);
		},
	};
	const settings = overrides.settings === undefined ? operatorSettings : overrides.settings;
	const useCase = new ErrorNotificationUseCase(repository, mailSender, time.clock, settings, logger);
	return { time, repository, mailSender, logs, useCase };
};

describe("ErrorNotificationUseCase.report", () => {
	it("sends the operator a mail without the error message, request body or credentials", async () => {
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

	it("sends the first, second and third occurrence of the same UTC day as separate mails", async () => {
		const { useCase, mailSender } = setup();

		await useCase.report("api GET", errorWithStack("first"));
		await useCase.report("api GET", errorWithStack("second"));
		await useCase.report("api GET", errorWithStack("third"));

		expect(mailSender.sent).toHaveLength(3);
		expect(mailSender.sent[0].text).toContain("この日の発生回数: 1");
		expect(mailSender.sent[1].text).toContain("この日の発生回数: 2");
		expect(mailSender.sent[2].text).toContain("この日の発生回数: 3");
	});

	it("does not send the fourth and later occurrences of the same UTC day, and only counts them", async () => {
		const { useCase, mailSender, repository } = setup();

		for (let attempt = 0; attempt < 6; attempt += 1) await useCase.report("api GET", errorWithStack("again"));

		expect(mailSender.sent).toHaveLength(3);
		expect(repository.rowCount()).toBe(1);
	});

	it("counts the occurrences of a UTC day from the first again on the next UTC day", async () => {
		const { useCase, mailSender, time } = setup({ start: "2026-12-28T23:59:59.999Z" });

		await useCase.report("api GET", errorWithStack("late"));
		time.set("2026-12-29T00:00:00.000Z");
		await useCase.report("api GET", errorWithStack("early"));

		expect(mailSender.sent).toHaveLength(2);
		expect(mailSender.sent[1].text).toContain("この日の発生回数: 1");
	});

	it("counts a different error on the same day separately", async () => {
		const { useCase, mailSender } = setup();

		for (let attempt = 0; attempt < 4; attempt += 1) await useCase.report("api GET", errorWithStack("same"));
		await useCase.report("api GET", errorWithStack("other", "RangeError", ["other (/app/src/c.ts:1:1)"]));

		expect(mailSender.sent.filter((mail) => mail.subject.includes("RangeError"))).toHaveLength(1);
		expect(mailSender.sent.filter((mail) => mail.subject.includes("TypeError"))).toHaveLength(3);
	});

	it("counts the occurrences of a simultaneous burst exactly once each, so only the first three send", async () => {
		const { useCase, mailSender, repository } = setup();

		await Promise.all(Array.from({ length: 6 }, () => useCase.report("api GET", errorWithStack("burst"))));

		expect(mailSender.sent).toHaveLength(3);
		expect(repository.rowCount()).toBe(1);
	});

	it("keeps counting after a mail for an occurrence fails, and logs the failure without throwing", async () => {
		const mailSender = new FakeMailSender();
		const { useCase, repository, logs } = setup({ mailSender });
		mailSender.failNext = 1;

		await expect(useCase.report("api GET", errorWithStack("one"))).resolves.toBeUndefined();
		await useCase.report("api GET", errorWithStack("two"));
		await useCase.report("api GET", errorWithStack("three"));
		await useCase.report("api GET", errorWithStack("four"));

		expect(logs.some((message) => message.includes("error notification send failed"))).toBe(true);
		expect(mailSender.sent).toHaveLength(2);
		expect(repository.rowCount()).toBe(1);
	});

	it("reports each error inside an AggregateError separately", async () => {
		const { useCase, mailSender } = setup();

		await useCase.report("scheduled", new AggregateError([errorWithStack("a", "TypeError"), errorWithStack("b", "RangeError")], "jobs"));

		expect(mailSender.sent).toHaveLength(2);
	});

	it("reports a non-Error value by its type only", async () => {
		const { useCase, mailSender } = setup();

		await useCase.report("api GET", "secret-string-value");

		expect(mailSender.sent).toHaveLength(1);
		expect(mailSender.sent[0].subject).toContain("non-error (string)");
		expect(JSON.stringify(mailSender.sent)).not.toContain("secret-string-value");
	});

	it("drops the report, logs it and records nothing when the operator address is not configured", async () => {
		const { useCase, mailSender, logs, repository } = setup({ settings: null });

		await useCase.report("api GET", errorWithStack("boom"));

		expect(mailSender.sent).toHaveLength(0);
		expect(repository.rowCount()).toBe(0);
		expect(logs).toHaveLength(1);
	});
});
