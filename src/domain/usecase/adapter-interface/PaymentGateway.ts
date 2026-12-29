import type { SubscriptionSnapshot } from "../../entity/BillingEvent";

export type CheckoutSessionRequest = {
	tenantId: string;
	planId: string;
	stripePriceId: string;
	successUrl: string;
	cancelUrl: string;
	idempotencyKey: string;
};

export type PortalSessionRequest = { stripeCustomerId: string; returnUrl: string; idempotencyKey: string };

export interface PaymentGateway {
	createCheckoutSession(request: CheckoutSessionRequest): Promise<{ url: string }>;
	createCustomerPortalSession(request: PortalSessionRequest): Promise<{ url: string }>;
	retrieveSubscription(subscriptionId: string): Promise<SubscriptionSnapshot>;
	cancelSubscription(subscriptionId: string): Promise<void>;
}
