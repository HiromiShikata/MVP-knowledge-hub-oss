import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { createRecordingSendEmail } from "../../mail/sendEmail.testSupport";
import { D1ErrorNotificationRepository } from "../../repository/D1ErrorNotificationRepository";
import { handleScheduled } from "./index";

const previousUtcDay = () => new Date(Date.now() - 24 * 60 * 60_000).toISOString().slice(0, 10);

describe("handleScheduled", () => {
	it("completes against the migrated database when the operator address is not configured", async () => {
		await expect(handleScheduled({ DB: env.DB })).resolves.toBeUndefined();
	});

	it("mails the operator the previous day's frequent errors from the daily digest job", async () => {
		const day = previousUtcDay();
		const repository = new D1ErrorNotificationRepository(env.DB);
		for (let attempt = 0; attempt < 4; attempt += 1) {
			await repository.recordOccurrence({ fingerprint: `fp-digest-${day}`, day, source: "scheduled digest test", kind: "TypeError" });
		}
		const recording = createRecordingSendEmail();
		const environment = { DB: env.DB, EMAIL: recording.binding, MAIL_SENDER_ADDRESS: "sender@example.test", OPERATOR_EMAIL_ADDRESS: "ops@example.test" };

		await handleScheduled(environment);
		await handleScheduled(environment);

		const digests = recording.messages.filter((message) => message.subject.includes(day));
		expect(digests).toHaveLength(1);
		expect(digests[0].text).toContain("発生元: scheduled digest test / エラーの種類: TypeError / 回数: 4");
	});

	it("mails the operator about a failing job and still reports the failure", async () => {
		const recording = createRecordingSendEmail();
		const environment = { DB: env.DB, EMAIL: recording.binding, MAIL_SENDER_ADDRESS: "sender@example.test", OPERATOR_EMAIL_ADDRESS: "ops@example.test" };
		const failingJob = {
			name: "always-fails",
			run: async () => {
				throw new Error("job failed token=secret-value");
			},
		};

		await expect(handleScheduled(environment, [failingJob])).rejects.toThrow(AggregateError);

		expect(recording.messages.some((message) => message.subject.includes("scheduled"))).toBe(true);
		expect(JSON.stringify(recording.messages)).not.toContain("secret-value");
	});
});
