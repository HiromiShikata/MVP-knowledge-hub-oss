import type { SubscriptionSnapshot } from "../../../domain/entity/BillingEvent";
import type { CheckoutSessionRequest, PaymentGateway, PortalSessionRequest } from "../../../domain/usecase/adapter-interface/PaymentGateway";
import { toSubscriptionSnapshot } from "./stripeEvent";

export const stripeApiVersion = "2026-12-16.endive";
const stripeApiOrigin = "https://api.stripe.com";

const requireUrl = (body: unknown): string => {
	const url = typeof body === "object" && body !== null ? (body as Record<string, unknown>).url : undefined;
	if (typeof url !== "string" || url === "") throw new Error("Stripe response has no url");
	return url;
};

export class StripePaymentGateway implements PaymentGateway {
	constructor(
		private readonly secretKey: string,
		private readonly taxRateId: string,
		private readonly fetcher: typeof fetch = fetch,
	) {}

	async createCheckoutSession(request: CheckoutSessionRequest): Promise<{ url: string }> {
		const form = new URLSearchParams({
			mode: "subscription",
			locale: "ja",
			client_reference_id: request.tenantId,
			"allowed_payment_method_types[0]": "card",
			"line_items[0][price]": request.stripePriceId,
			"line_items[0][quantity]": "1",
			"line_items[0][tax_rates][0]": this.taxRateId,
			success_url: request.successUrl,
			cancel_url: request.cancelUrl,
			"metadata[tenant_id]": request.tenantId,
			"metadata[plan_id]": request.planId,
			"subscription_data[metadata][tenant_id]": request.tenantId,
			"subscription_data[metadata][plan_id]": request.planId,
		});
		return { url: requireUrl(await this.post("/v1/checkout/sessions", form, request.idempotencyKey, true)) };
	}

	async createCustomerPortalSession(request: PortalSessionRequest): Promise<{ url: string }> {
		const form = new URLSearchParams({ customer: request.stripeCustomerId, return_url: request.returnUrl });
		return { url: requireUrl(await this.post("/v1/billing_portal/sessions", form, request.idempotencyKey)) };
	}

	async retrieveSubscription(subscriptionId: string): Promise<SubscriptionSnapshot> {
		const response = await this.fetcher(`${stripeApiOrigin}/v1/subscriptions/${encodeURIComponent(subscriptionId)}`, {
			method: "GET",
			headers: this.headers(),
		});
		if (!response.ok) throw new Error(`Stripe request failed: /v1/subscriptions ${response.status}`);
		return toSubscriptionSnapshot(await response.json());
	}

	async cancelSubscription(subscriptionId: string): Promise<void> {
		const response = await this.fetcher(`${stripeApiOrigin}/v1/subscriptions/${encodeURIComponent(subscriptionId)}`, {
			method: "DELETE",
			headers: this.headers(),
		});
		if (!response.ok) throw new Error(`Stripe request failed: /v1/subscriptions ${response.status}`);
	}

	private headers(): Record<string, string> {
		return { Authorization: `Bearer ${this.secretKey}`, "Stripe-Version": stripeApiVersion };
	}

	private async post(path: string, form: URLSearchParams, idempotencyKey: string, retryConflict: boolean = false): Promise<unknown> {
		const body = form.toString();
		for (let attempt = 0; ; attempt += 1) {
			const response = await this.fetcher(`${stripeApiOrigin}${path}`, {
				method: "POST",
				headers: {
					...this.headers(),
					"Content-Type": "application/x-www-form-urlencoded",
					"Idempotency-Key": idempotencyKey,
				},
				body,
			});
			if (response.ok) return response.json();
			if (!retryConflict || response.status !== 409 || attempt >= 3) {
				throw new Error(`Stripe request failed: ${path} ${response.status}`);
			}
			await new Promise((resolve) => setTimeout(resolve, 200));
		}
	}
}
