import { describe, expect, it } from "vitest";
import type { BillingEnvironment } from "./billingEndpoint";
import { handleStripeWebhook } from "./stripeWebhook";

const clock = { now: () => new Date("2027-01-02T00:00:00.000Z") };
const environment = { DB: {}, STRIPE_WEBHOOK_SECRET: "whsec_example" } as unknown as BillingEnvironment;

const streamedRequest = (chunkCount: number, chunkBytes: number) => {
	const pulled = { chunks: 0 };
	const chunk = new TextEncoder().encode("a".repeat(chunkBytes));
	const body = new ReadableStream<Uint8Array>({
		pull(controller) {
			if (pulled.chunks >= chunkCount) {
				controller.close();
				return;
			}
			pulled.chunks += 1;
			controller.enqueue(chunk);
		},
	});
	const request = new Request("https://example.com/api/stripe/webhook", { method: "POST", body, duplex: "half" } as RequestInit);
	return { request, pulled, chunkCount };
};

describe("handleStripeWebhook", () => {
	it("rejects an oversized payload as invalid input before reading all of it", async () => {
		const { request, pulled, chunkCount } = streamedRequest(60, 100_000);

		await expect(handleStripeWebhook(request, environment, clock)).rejects.toMatchObject({ code: "invalid_input" });
		expect(pulled.chunks).toBeLessThan(chunkCount);
	});
});
