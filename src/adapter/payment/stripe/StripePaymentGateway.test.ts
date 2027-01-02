import { describe, expect, it } from "vitest";
import { StripePaymentGateway } from "./StripePaymentGateway";

type Captured = { url: string; method: string; headers: Record<string, string>; body: string };

const fakeFetch = (respond: (captured: Captured) => Response, captured: Captured[]) =>
	(async (input: string | URL | Request, init?: RequestInit) => {
		const headers = Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>));
		const entry = { url: String(input), method: init?.method ?? "GET", headers, body: String(init?.body ?? "") };
		captured.push(entry);
		return respond(entry);
	}) as typeof fetch;

const jsonResponse = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });

describe("StripePaymentGateway.createCheckoutSession", () => {
	it("posts a card subscription checkout with the tax rate, tenant, plan, locale, return URLs and idempotency key", async () => {
		const captured: Captured[] = [];
		const gateway = new StripePaymentGateway(
			"sk_test_unit",
			"txr_test_unit",
			fakeFetch(() => jsonResponse({ id: "cs_1", url: "https://checkout.stripe.com/c/pay/cs_1" }), captured),
		);

		const result = await gateway.createCheckoutSession({
			tenantId: "tenant-1",
			planId: "plan-1",
			stripePriceId: "price_1",
			successUrl: "https://app.example.test/billing/success",
			cancelUrl: "https://app.example.test/billing/cancel",
			idempotencyKey: "key-1",
		});

		expect(result).toEqual({ url: "https://checkout.stripe.com/c/pay/cs_1" });
		expect(captured).toHaveLength(1);
		const [request] = captured;
		expect(request.url).toBe("https://api.stripe.com/v1/checkout/sessions");
		expect(request.method).toBe("POST");
		expect(request.headers["Stripe-Version"]).toBe("2026-12-16.endive");
		expect(request.headers["Idempotency-Key"]).toBe("key-1");
		expect(request.headers.Authorization).toBe("Bearer sk_test_unit");
		const form = new URLSearchParams(request.body);
		expect(Object.fromEntries(form)).toEqual({
			mode: "subscription",
			locale: "ja",
			client_reference_id: "tenant-1",
			"allowed_payment_method_types[0]": "card",
			"line_items[0][price]": "price_1",
			"line_items[0][quantity]": "1",
			"line_items[0][tax_rates][0]": "txr_test_unit",
			success_url: "https://app.example.test/billing/success",
			cancel_url: "https://app.example.test/billing/cancel",
			"metadata[tenant_id]": "tenant-1",
			"metadata[plan_id]": "plan-1",
			"subscription_data[metadata][tenant_id]": "tenant-1",
			"subscription_data[metadata][plan_id]": "plan-1",
		});
	});

	it("retries a concurrent idempotency conflict and returns the session from Stripe", async () => {
		const captured: Captured[] = [];
		let attempts = 0;
		const gateway = new StripePaymentGateway(
			"sk_test_unit",
			"txr_test_unit",
			fakeFetch(() => {
				attempts += 1;
				return attempts === 1
					? jsonResponse({ error: { message: "request in progress" } }, 409)
					: jsonResponse({ id: "cs_2", url: "https://checkout.stripe.com/c/pay/cs_2" });
			}, captured),
		);
		const input = {
			tenantId: "tenant-1",
			planId: "plan-1",
			stripePriceId: "price_1",
			successUrl: "https://app.example.test/billing/success",
			cancelUrl: "https://app.example.test/billing/cancel",
			idempotencyKey: "key-1",
		};

		expect(await gateway.createCheckoutSession(input)).toEqual({ url: "https://checkout.stripe.com/c/pay/cs_2" });
		expect(captured).toHaveLength(2);
		expect(captured[1].headers["Idempotency-Key"]).toBe(captured[0].headers["Idempotency-Key"]);
		expect(captured[1].body).toBe(captured[0].body);
	});

	it("fails after three retries when the idempotency conflict persists", async () => {
		const captured: Captured[] = [];
		const gateway = new StripePaymentGateway(
			"sk_test_unit",
			"txr_test_unit",
			fakeFetch(() => jsonResponse({ error: { message: "request in progress" } }, 409), captured),
		);

		await expect(
			gateway.createCheckoutSession({
				tenantId: "tenant-1",
				planId: "plan-1",
				stripePriceId: "price_1",
				successUrl: "https://app.example.test/billing/success",
				cancelUrl: "https://app.example.test/billing/cancel",
				idempotencyKey: "key-1",
			}),
		).rejects.toThrow("Stripe request failed: /v1/checkout/sessions 409");
		expect(captured).toHaveLength(4);
	});

	it.each([400, 500])("fails immediately for a %s response", async (status) => {
		const captured: Captured[] = [];
		const gateway = new StripePaymentGateway(
			"sk_test_unit",
			"txr_test_unit",
			fakeFetch(() => jsonResponse({ error: { message: "secret detail" } }, status), captured),
		);
		await expect(
			gateway.createCheckoutSession({
				tenantId: "tenant-1",
				planId: "plan-1",
				stripePriceId: "price_1",
				successUrl: "https://app.example.test/s",
				cancelUrl: "https://app.example.test/c",
				idempotencyKey: "key-1",
			}),
		).rejects.toThrow(`Stripe request failed: /v1/checkout/sessions ${status}`);
		expect(captured).toHaveLength(1);
	});
});

describe("StripePaymentGateway.createCustomerPortalSession", () => {
	it("posts a portal session for the Stripe customer with the return URL", async () => {
		const captured: Captured[] = [];
		const gateway = new StripePaymentGateway(
			"sk_test_unit",
			"txr_test_unit",
			fakeFetch(() => jsonResponse({ id: "bps_1", url: "https://billing.stripe.com/p/session/bps_1" }), captured),
		);

		const result = await gateway.createCustomerPortalSession({
			stripeCustomerId: "cus_1",
			returnUrl: "https://app.example.test/billing",
			idempotencyKey: "key-2",
		});

		expect(result).toEqual({ url: "https://billing.stripe.com/p/session/bps_1" });
		expect(captured[0].url).toBe("https://api.stripe.com/v1/billing_portal/sessions");
		expect(Object.fromEntries(new URLSearchParams(captured[0].body))).toEqual({
			customer: "cus_1",
			return_url: "https://app.example.test/billing",
		});
		expect(captured[0].headers["Idempotency-Key"]).toBe("key-2");
	});
});

describe("StripePaymentGateway.cancelSubscription", () => {
	it("deletes the subscription at Stripe", async () => {
		const captured: Captured[] = [];
		const gateway = new StripePaymentGateway(
			"sk_test_unit",
			"txr_test_unit",
			fakeFetch(() => jsonResponse({ id: "sub_2", status: "canceled" }), captured),
		);

		await gateway.cancelSubscription("sub_2");

		expect(captured[0].method).toBe("DELETE");
		expect(captured[0].url).toBe("https://api.stripe.com/v1/subscriptions/sub_2");
		expect(captured[0].headers["Stripe-Version"]).toBe("2026-12-16.endive");
	});

	it("throws when Stripe refuses the cancellation", async () => {
		const gateway = new StripePaymentGateway(
			"sk_test_unit",
			"txr_test_unit",
			fakeFetch(() => jsonResponse({}, 500), []),
		);
		await expect(gateway.cancelSubscription("sub_2")).rejects.toThrow("Stripe request failed: /v1/subscriptions 500");
	});
});

describe("StripePaymentGateway.retrieveSubscription", () => {
	it("gets the subscription and maps it to the snapshot", async () => {
		const captured: Captured[] = [];
		const gateway = new StripePaymentGateway(
			"sk_test_unit",
			"txr_test_unit",
			fakeFetch(
				() =>
					jsonResponse({
						id: "sub_1",
						customer: "cus_1",
						status: "active",
						cancel_at_period_end: false,
						ended_at: null,
						items: { data: [{ current_period_end: 1_803_000_000 }] },
					}),
				captured,
			),
		);

		expect(await gateway.retrieveSubscription("sub_1")).toEqual({
			subscriptionId: "sub_1",
			customerId: "cus_1",
			paid: true,
			ended: false,
			cancelAtPeriodEnd: false,
			currentPeriodEndSeconds: 1_803_000_000,
			endedAtSeconds: null,
		});
		expect(captured[0].method).toBe("GET");
		expect(captured[0].url).toBe("https://api.stripe.com/v1/subscriptions/sub_1");
		expect(captured[0].headers["Stripe-Version"]).toBe("2026-12-16.endive");
	});
});
