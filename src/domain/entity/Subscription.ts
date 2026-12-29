export type SubscriptionStatus = "active" | "payment_failed" | "ended";

export type Subscription = {
	stripeSubscriptionId: string;
	tenantId: string;
	planId: string;
	stripeCustomerId: string;
	status: SubscriptionStatus;
	cancelAtPeriodEnd: boolean;
	currentPeriodEnd: string;
	endedAt: string | null;
	lastEventCreated: number;
	createdAt: string;
	updatedAt: string;
};
