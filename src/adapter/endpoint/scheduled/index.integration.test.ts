import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { createRecordingSendEmail } from "../../mail/sendEmail.testSupport";
import { handleScheduled } from "./index";

describe("handleScheduled", () => {
	it("completes against the migrated database while no scheduled job is registered", async () => {
		await expect(handleScheduled({ DB: env.DB })).resolves.toBeUndefined();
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

		expect(recording.messages).toHaveLength(1);
		expect(recording.messages[0].subject).toContain("scheduled");
		expect(JSON.stringify(recording.messages)).not.toContain("secret-value");
	});
});
