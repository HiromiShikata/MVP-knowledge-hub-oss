import type { Plan } from "../../entity/Plan";
import type { Subscription } from "../../entity/Subscription";
import type { AuditAction } from "../output";

export type ProcessedEvent = { eventId: string; kind: string; receivedAt: string };

export type WebhookAuditEntry = { id: string; actorUserId: string; action: AuditAction; createdAt: string };

export type CheckoutSession = { tenantId: string; planId: string; attemptId: string; url: string | null; expiresAt: string };

export class LiveSubscriptionConflictError extends Error {
	constructor() {
		super("live_subscription_conflict");
	}
}

export type SubscriptionChange =
	| { kind: "start"; subscription: Subscription }
	| { kind: "payment_recovered"; subscriptionId: string; eventCreatedSeconds: number; updatedAt: string }
	| { kind: "payment_failed"; subscriptionId: string; eventCreatedSeconds: number; updatedAt: string }
	| {
			kind: "schedule_changed";
			subscriptionId: string;
			eventCreatedSeconds: number;
			updatedAt: string;
			cancelAtPeriodEnd: boolean;
			currentPeriodEnd: string;
	  }
	| {
			kind: "ended";
			subscriptionId: string;
			eventCreatedSeconds: number;
			updatedAt: string;
			cancelAtPeriodEnd: boolean;
			currentPeriodEnd: string;
			endedAt: string;
	  };

export interface BillingRepository {
	findPlanById(planId: string): Promise<Plan | null>;
	findLiveSubscriptionByTenant(tenantId: string): Promise<Subscription | null>;
	hasProcessedEvent(eventId: string): Promise<boolean>;
	/** Throws LiveSubscriptionConflictError when a start would make a second live subscription for the tenant. */
	applyWebhookEvent(processed: ProcessedEvent, change: SubscriptionChange | null, audit?: WebhookAuditEntry | null): Promise<void>;
	findCheckoutSession(tenantId: string, planId: string): Promise<CheckoutSession | null>;
	/** Takes the slot for a new attempt unless a session or an attempt still unexpired at `now` holds it. */
	reserveCheckoutSession(reservation: { tenantId: string; planId: string; attemptId: string; now: string; reservedUntil: string }): Promise<boolean>;
	completeCheckoutSession(completion: { tenantId: string; planId: string; attemptId: string; url: string; expiresAt: string }): Promise<void>;
}
