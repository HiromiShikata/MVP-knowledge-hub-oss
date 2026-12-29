export type SubscriptionSnapshot = {
	subscriptionId: string;
	customerId: string;
	paid: boolean;
	ended: boolean;
	cancelAtPeriodEnd: boolean;
	currentPeriodEndSeconds: number;
	endedAtSeconds: number | null;
};

type BillingEventBase = { eventId: string; createdSeconds: number };

export type BillingEvent =
	| (BillingEventBase & { kind: "checkout_completed"; tenantId: string; planId: string; subscriptionId: string; customerId: string })
	| (BillingEventBase & { kind: "invoice_paid"; subscriptionId: string })
	| (BillingEventBase & { kind: "invoice_payment_failed"; subscriptionId: string })
	| (BillingEventBase & { kind: "subscription_updated"; subscription: SubscriptionSnapshot })
	| (BillingEventBase & { kind: "subscription_deleted"; subscription: SubscriptionSnapshot });
