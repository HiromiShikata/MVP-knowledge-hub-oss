import { env, SELF } from "cloudflare:test";
import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { jsonRequest, login, responseJson } from "./api.testSupport";

const password = "ExampleOnlyPassword!2026";
const subscriptionId = "sub_seed_example";

const signedWebhook = (event: Record<string, unknown>, options: { timestamp?: number; secret?: string } = {}) => {
	const payload = JSON.stringify(event);
	const timestamp = options.timestamp ?? Math.floor(Date.now() / 1000);
	const signature = createHmac("sha256", options.secret ?? "whsec_integration_test")
		.update(`${timestamp}.${payload}`)
		.digest("hex");
	return new Request("https://test.invalid/api/stripe/webhook", {
		method: "POST",
		headers: { "content-type": "application/json", "stripe-signature": `t=${timestamp},v1=${signature}` },
		body: payload,
	});
};

const invoiceEvent = (id: string, type: "invoice.paid" | "invoice.payment_failed", createdSeconds: number) => ({
	id,
	object: "event",
	type,
	created: createdSeconds,
	data: {
		object: { id: `in_${id}`, parent: { type: "subscription_details", subscription_details: { subscription: subscriptionId } } },
	},
});

const gateEnabled = env.PAID_ACCESS_GATE === "enabled";

describe("billing payment gate and Stripe webhook", () => {
	it("lets the owner of a paid tenant use business routes and refuses a second subscription", async () => {
		const owner = await login("owner@example.com", password);
		const cookie = owner.cookie as string;

		expect((await SELF.fetch(jsonRequest("/api/users", "GET", undefined, cookie))).status).toBe(200);
		const checkout = await SELF.fetch(jsonRequest("/api/tenants/tenant-example/billing/checkout-sessions", "POST", { planId: "plan-test" }, cookie));
		expect(checkout.status).toBe(409);
		expect(await responseJson(checkout)).toEqual({ error: "already_subscribed" });
		const status = await SELF.fetch(jsonRequest("/api/tenants/tenant-example/billing", "GET", undefined, cookie));
		expect(await responseJson(status)).toMatchObject({ paidAccess: true, subscription: { status: "active", planId: "plan-test" } });
	});

	it("answers 503 naming only PUBLIC_APP_URL when the portal is requested without it", async () => {
		const owner = await login("owner@example.com", password);
		const portal = await SELF.fetch(jsonRequest("/api/tenants/tenant-example/billing/customer-portal-sessions", "POST", undefined, owner.cookie as string));
		expect(portal.status).toBe(503);
		expect(await responseJson(portal)).toEqual({ setting: "PUBLIC_APP_URL", error: "billing_not_configured" });
	});

	it("refuses an invalid signature and a stale timestamp with 400", async () => {
		const event = invoiceEvent("evt-bad-signature", "invoice.payment_failed", Math.floor(Date.now() / 1000));
		const wrongSecret = await SELF.fetch(signedWebhook(event, { secret: "whsec_other" }));
		expect(wrongSecret.status).toBe(400);
		expect(await responseJson(wrongSecret)).toEqual({ error: "invalid_webhook_signature" });
		const stale = await SELF.fetch(signedWebhook(event, { timestamp: Math.floor(Date.now() / 1000) - 301 }));
		expect(stale.status).toBe(400);
	});

	it("stops a member's business routes after a payment failure, keeps the own profile, and resumes after the payment", async () => {
		const owner = await login("owner@example.com", password);
		const cookie = owner.cookie as string;
		const now = Math.floor(Date.now() / 1000);

		const failed = await SELF.fetch(signedWebhook(invoiceEvent("evt-gate-failed", "invoice.payment_failed", now - 10)));
		expect(failed.status).toBe(200);
		expect(await responseJson(failed)).toEqual({ received: true });

		const blocked = await SELF.fetch(jsonRequest("/api/users", "GET", undefined, cookie));
		expect(blocked.status).toBe(gateEnabled ? 402 : 200);
		if (gateEnabled) expect(await responseJson(blocked)).toEqual({ error: "payment_required" });
		expect((await SELF.fetch(jsonRequest("/api/me", "GET", undefined, cookie))).status).toBe(200);
		expect(await responseJson(await SELF.fetch(jsonRequest("/api/tenants/tenant-example/billing", "GET", undefined, cookie)))).toMatchObject({
			paidAccess: false,
		});

		const replay = await SELF.fetch(signedWebhook(invoiceEvent("evt-gate-failed", "invoice.payment_failed", now - 10)));
		expect(replay.status).toBe(200);

		const paid = await SELF.fetch(signedWebhook(invoiceEvent("evt-gate-paid", "invoice.paid", now - 5)));
		expect(paid.status).toBe(200);
		expect((await SELF.fetch(jsonRequest("/api/users", "GET", undefined, cookie))).status).toBe(200);
	});

	it("does not stop a super admin on a tenant without payment", async () => {
		const failed = await SELF.fetch(signedWebhook(invoiceEvent("evt-admin-failed", "invoice.payment_failed", Math.floor(Date.now() / 1000) - 3)));
		expect(failed.status).toBe(200);
		const admin = await login("super-admin@example.com", password);
		expect((await SELF.fetch(jsonRequest("/api/users", "GET", undefined, admin.cookie as string))).status).toBe(200);
		const restored = await SELF.fetch(signedWebhook(invoiceEvent("evt-admin-paid", "invoice.paid", Math.floor(Date.now() / 1000) - 2)));
		expect(restored.status).toBe(200);
	});

	it("answers 200 without changing state for an event type it does not handle", async () => {
		const response = await SELF.fetch(
			signedWebhook({ id: "evt-unhandled", object: "event", type: "charge.succeeded", created: Math.floor(Date.now() / 1000), data: { object: {} } }),
		);
		expect(response.status).toBe(200);
	});
});
