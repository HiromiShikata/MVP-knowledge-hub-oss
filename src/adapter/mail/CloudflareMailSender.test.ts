import { describe, expect, it } from "vitest";
import { CloudflareMailSender } from "./CloudflareMailSender";
import { createRecordingSendEmail } from "./sendEmail.testSupport";

const message = { to: "ops@example.test", from: "sender@example.test", subject: "subject", html: "<p>html</p>", text: "text" };

describe("CloudflareMailSender", () => {
	it("passes the fields to env.EMAIL.send", async () => {
		const recording = createRecordingSendEmail();

		await new CloudflareMailSender(recording.binding).send(message);

		expect(recording.messages).toEqual([message]);
	});

	it("propagates a delivery failure from the binding", async () => {
		const recording = createRecordingSendEmail();
		recording.state.fail = true;

		await expect(new CloudflareMailSender(recording.binding).send(message)).rejects.toThrow("E_DELIVERY_FAILED");
	});
});
