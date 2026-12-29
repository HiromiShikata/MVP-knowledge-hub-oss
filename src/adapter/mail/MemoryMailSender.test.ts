import { describe, expect, it } from "vitest";
import { MemoryMailSender } from "./MemoryMailSender";

const message = { to: "ops@example.test", from: "sender@example.test", subject: "subject", html: "<p>html</p>", text: "text" };

describe("MemoryMailSender", () => {
	it("records sent mail", async () => {
		const sender = new MemoryMailSender();

		await sender.send(message);

		expect(sender.sent).toEqual([message]);
	});

	it("fails the configured number of sends and records nothing for them", async () => {
		const sender = new MemoryMailSender();
		sender.failNext = 1;

		await expect(sender.send(message)).rejects.toThrow("E_DELIVERY_FAILED");
		await sender.send(message);

		expect(sender.sent).toHaveLength(1);
	});
});
