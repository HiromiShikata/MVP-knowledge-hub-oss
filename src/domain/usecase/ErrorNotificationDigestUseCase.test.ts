import { describe, expect, it } from "vitest";
import { ErrorNotificationDigestUseCase } from "./ErrorNotificationDigestUseCase";
import { ErrorNotificationUseCase } from "./ErrorNotificationUseCase";
import { createClock, errorWithStack, FakeErrorNotificationRepository, FakeMailSender, operatorSettings } from "./errorNotification.testSupport";

const setup = (start: string, mailSender = new FakeMailSender(), settings: typeof operatorSettings | null = operatorSettings) => {
	const time = createClock(start);
	const repository = new FakeErrorNotificationRepository();
	const logs: string[] = [];
	const logger = {
		error: (message: string) => {
			logs.push(message);
		},
	};
	const reporter = new ErrorNotificationUseCase(repository, mailSender, time.clock, settings, logger);
	const digest = new ErrorNotificationDigestUseCase(repository, mailSender, time.clock, settings, logger);
	return { time, repository, mailSender, logs, reporter, digest };
};

const reportTimes = async (reporter: ErrorNotificationUseCase, count: number, name = "TypeError") => {
	for (let attempt = 0; attempt < count; attempt += 1) await reporter.report("api GET", errorWithStack("again", name));
};

describe("ErrorNotificationDigestUseCase.sendPreviousDay", () => {
	it("sends one mail for the previous UTC day listing each error seen four or more times, with its count", async () => {
		const { time, reporter, digest, mailSender } = setup("2026-12-28T12:00:00.000Z");
		await reportTimes(reporter, 5);
		await reportTimes(reporter, 3, "RangeError");
		mailSender.sent.length = 0;
		time.set("2026-12-29T00:05:00.000Z");

		await digest.sendPreviousDay();

		expect(mailSender.sent).toHaveLength(1);
		const [mail] = mailSender.sent;
		expect(mail.to).toBe("ops@example.test");
		expect(mail.subject).toContain("2026-12-28");
		expect(mail.text).toContain("発生元: api GET / エラーの種類: TypeError / 回数: 5");
		expect(mail.text).not.toContain("RangeError");
	});

	it("does not send a mail when no error on the previous UTC day reached four occurrences", async () => {
		const { time, reporter, digest, mailSender } = setup("2026-12-28T12:00:00.000Z");
		await reportTimes(reporter, 3);
		mailSender.sent.length = 0;
		time.set("2026-12-29T00:05:00.000Z");

		await digest.sendPreviousDay();

		expect(mailSender.sent).toHaveLength(0);
	});

	it("does not send a mail when the previous UTC day had no error at all", async () => {
		const { time, digest, mailSender } = setup("2026-12-29T00:05:00.000Z");

		await digest.sendPreviousDay();

		expect(mailSender.sent).toHaveLength(0);
	});

	it("counts the occurrence at the last millisecond of a UTC day for that day, not the next one", async () => {
		const { time, reporter, digest, mailSender } = setup("2026-12-28T23:59:59.999Z");
		await reportTimes(reporter, 4);
		time.set("2026-12-29T00:00:00.000Z");
		await reportTimes(reporter, 1);
		mailSender.sent.length = 0;
		time.set("2026-12-29T00:05:00.000Z");

		await digest.sendPreviousDay();

		expect(mailSender.sent).toHaveLength(1);
		expect(mailSender.sent[0].text).toContain("回数: 4");
	});

	it("does not send the same day's digest twice when the job runs twice on the same day", async () => {
		const { time, reporter, digest, mailSender } = setup("2026-12-28T12:00:00.000Z");
		await reportTimes(reporter, 4);
		mailSender.sent.length = 0;
		time.set("2026-12-29T00:05:00.000Z");

		await digest.sendPreviousDay();
		await digest.sendPreviousDay();

		expect(mailSender.sent).toHaveLength(1);
	});

	it("sends again on the next run after the mail send failed, and marks the failure", async () => {
		const mailSender = new FakeMailSender();
		const { time, reporter, digest, repository } = setup("2026-12-28T12:00:00.000Z", mailSender);
		await reportTimes(reporter, 4);
		mailSender.sent.length = 0;
		time.set("2026-12-29T00:05:00.000Z");
		mailSender.failNext = 1;

		await expect(digest.sendPreviousDay()).rejects.toThrow("E_DELIVERY_FAILED");
		expect(repository.digestState("2026-12-28")).toBe("failed");
		await digest.sendPreviousDay();

		expect(mailSender.sent).toHaveLength(1);
		expect(repository.digestState("2026-12-28")).toBe("sent");
	});

	it("does not send a digest whose previous run is still marked as sending", async () => {
		const { time, reporter, digest, mailSender, repository } = setup("2026-12-28T12:00:00.000Z");
		await reportTimes(reporter, 4);
		mailSender.sent.length = 0;
		time.set("2026-12-29T00:05:00.000Z");
		await repository.claimDigest({ day: "2026-12-28", now: "2026-12-29T00:04:00.000Z" });

		await digest.sendPreviousDay();

		expect(mailSender.sent).toHaveLength(0);
	});

	it("logs and sends nothing when the operator address is not configured", async () => {
		const { time, digest, mailSender, logs, repository } = setup("2026-12-29T00:05:00.000Z", new FakeMailSender(), null);
		time.set("2026-12-29T00:05:00.000Z");

		await digest.sendPreviousDay();

		expect(mailSender.sent).toHaveLength(0);
		expect(repository.digestState("2026-12-28")).toBeUndefined();
		expect(logs).toHaveLength(1);
	});

	it("keeps the mail the operator got when marking it sent fails, and still does not send it again", async () => {
		const { time, reporter, digest, mailSender, repository } = setup("2026-12-28T12:00:00.000Z");
		await reportTimes(reporter, 4);
		mailSender.sent.length = 0;
		time.set("2026-12-29T00:05:00.000Z");
		const markDigestSent = repository.markDigestSent.bind(repository);
		repository.markDigestSent = async () => {
			throw new Error("D1 unavailable");
		};

		await expect(digest.sendPreviousDay()).rejects.toThrow("D1 unavailable");
		repository.markDigestSent = markDigestSent;
		await digest.sendPreviousDay();

		expect(mailSender.sent).toHaveLength(1);
	});
});
