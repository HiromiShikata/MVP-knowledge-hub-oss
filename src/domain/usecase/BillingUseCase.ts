import type { BillingEvent } from "../entity/BillingEvent";
import type { Subscription, SubscriptionStatus } from "../entity/Subscription";
import type { Tenant } from "../entity/Tenant";
import { hasPaidAccess, requiresPaidAccess } from "../policy/billingPolicy";
import { recordAuditLog } from "./accessControl";
import type { AuditLogRepository } from "./adapter-interface/AuditLogRepository";
import { type BillingRepository, LiveSubscriptionConflictError, type SubscriptionChange, type WebhookAuditEntry } from "./adapter-interface/BillingRepository";
import type { Clock } from "./adapter-interface/Clock";
import type { PaymentGateway } from "./adapter-interface/PaymentGateway";
import type { CurrentUser } from "./CurrentUser";
import { DomainError } from "./DomainError";
import { type Input, requireText } from "./input";
import type { AuditAction } from "./output";

export type BillingStatusResponse = {
	paidAccess: boolean;
	subscription: {
		status: SubscriptionStatus;
		planId: string;
		cancelAtPeriodEnd: boolean;
		currentPeriodEnd: string;
		endedAt: string | null;
	} | null;
};

/** The actor of changes that no person made, such as Stripe webhooks. It has no users row, so the audit log shows an empty actor name. */
export const stripeWebhookActorId = "stripe-webhook";
const checkoutAttemptLifetimeMs = 5 * 60 * 1000;
const checkoutSessionLifetimeMs = 23 * 60 * 60 * 1000;

const isoFromSeconds = (seconds: number) => new Date(seconds * 1000).toISOString();
const isoAfter = (now: Date, lifetimeMs: number) => new Date(now.getTime() + lifetimeMs).toISOString();

const webhookAuditActionOf = (change: SubscriptionChange): AuditAction => {
	switch (change.kind) {
		case "start":
			return "billing.subscription_started";
		case "payment_failed":
			return "billing.subscription_suspended";
		case "payment_recovered":
			return "billing.subscription_resumed";
		case "schedule_changed":
			return "billing.subscription_schedule_changed";
		case "ended":
			return "billing.subscription_ended";
	}
};

const requireTenantOwner = (current: CurrentUser, tenant: Tenant) => {
	if (current.actor.tenantId !== tenant.id || !current.actor.roles.some((role) => role.isOwner)) throw new DomainError("forbidden");
};

export const requirePaidAccess = async (billing: BillingRepository, current: CurrentUser, method: string, pathname: string) => {
	if (!requiresPaidAccess(current.actor, method, pathname)) return;
	const subscription = current.actor.tenantId ? await billing.findLiveSubscriptionByTenant(current.actor.tenantId) : null;
	if (!hasPaidAccess(subscription)) throw new DomainError("payment_required");
};

export class BillingUseCase {
	constructor(
		private readonly billing: BillingRepository,
		private readonly gateway: () => PaymentGateway,
		private readonly clock: Clock,
		private readonly publicAppUrl: string | null,
		private readonly auditLogs: AuditLogRepository,
	) {}

	async status(tenant: Tenant): Promise<BillingStatusResponse> {
		const subscription = await this.billing.findLiveSubscriptionByTenant(tenant.id);
		return {
			paidAccess: hasPaidAccess(subscription),
			subscription: subscription ? toStatusSubscription(subscription) : null,
		};
	}

	async createCheckoutSession(current: CurrentUser, tenant: Tenant, input: Input): Promise<{ url: string }> {
		requireTenantOwner(current, tenant);
		const planId = requireText(input.planId);
		const plan = await this.billing.findPlanById(planId);
		if (!plan) throw new DomainError("not_found");
		if (await this.billing.findLiveSubscriptionByTenant(tenant.id)) throw new DomainError("already_subscribed");
		const appUrl = this.requireAppUrl();
		const gateway = this.gateway();
		const now = this.clock.now();
		const stored = await this.billing.findCheckoutSession(tenant.id, plan.id);
		if (stored && stored.expiresAt > now.toISOString()) {
			return this.reuseCheckoutSession(stored, plan.id, plan.stripePriceId, appUrl, gateway, now);
		}
		const attemptId = crypto.randomUUID();
		const reserved = await this.billing.reserveCheckoutSession({
			tenantId: tenant.id,
			planId: plan.id,
			attemptId,
			now: now.toISOString(),
			reservedUntil: isoAfter(now, checkoutAttemptLifetimeMs),
		});
		if (!reserved) {
			const raced = await this.billing.findCheckoutSession(tenant.id, plan.id);
			if (raced && raced.expiresAt > now.toISOString()) return this.reuseCheckoutSession(raced, plan.id, plan.stripePriceId, appUrl, gateway, now);
			throw new DomainError("checkout_in_progress");
		}
		const session = await this.reuseCheckoutSession(
			{ tenantId: tenant.id, planId: plan.id, attemptId, url: null, expiresAt: isoAfter(now, checkoutAttemptLifetimeMs) },
			plan.id,
			plan.stripePriceId,
			appUrl,
			gateway,
			now,
		);
		await recordAuditLog(
			this.auditLogs,
			{
				tenantId: tenant.id,
				actorUserId: current.user.id,
				action: "billing.checkout_started",
				targetType: "tenant",
				targetId: tenant.id,
				targetLabel: tenant.name,
			},
			this.clock,
		);
		return session;
	}

	private async reuseCheckoutSession(
		stored: { tenantId: string; planId: string; attemptId: string; url: string | null; expiresAt: string },
		planId: string,
		stripePriceId: string,
		appUrl: string,
		gateway: PaymentGateway,
		now: Date,
	): Promise<{ url: string }> {
		if (stored.url !== null) return { url: stored.url };
		const session = await gateway.createCheckoutSession({
			tenantId: stored.tenantId,
			planId,
			stripePriceId,
			successUrl: `${appUrl}/billing/success`,
			cancelUrl: `${appUrl}/billing/cancel`,
			idempotencyKey: stored.attemptId,
		});
		await this.billing.completeCheckoutSession({
			tenantId: stored.tenantId,
			planId,
			attemptId: stored.attemptId,
			url: session.url,
			expiresAt: isoAfter(now, checkoutSessionLifetimeMs),
		});
		return session;
	}

	async createCustomerPortalSession(current: CurrentUser, tenant: Tenant): Promise<{ url: string }> {
		requireTenantOwner(current, tenant);
		const subscription = await this.billing.findLiveSubscriptionByTenant(tenant.id);
		if (!subscription) throw new DomainError("subscription_not_found");
		const appUrl = this.requireAppUrl();
		const session = await this.gateway().createCustomerPortalSession({
			stripeCustomerId: subscription.stripeCustomerId,
			returnUrl: `${appUrl}/billing`,
			idempotencyKey: crypto.randomUUID(),
		});
		await recordAuditLog(
			this.auditLogs,
			{
				tenantId: tenant.id,
				actorUserId: current.user.id,
				action: "billing.portal_opened",
				targetType: "tenant",
				targetId: tenant.id,
				targetLabel: tenant.name,
			},
			this.clock,
		);
		return session;
	}

	async applyWebhookEvent(event: BillingEvent): Promise<void> {
		if (await this.billing.hasProcessedEvent(event.eventId)) return;
		const receivedAt = this.clock.now().toISOString();
		const change = await this.changeFor(event, receivedAt);
		const processed = { eventId: event.eventId, kind: event.kind, receivedAt };
		try {
			await this.billing.applyWebhookEvent(processed, change, change ? this.webhookAuditFor(change, receivedAt) : null);
		} catch (error) {
			if (!(error instanceof LiveSubscriptionConflictError) || event.kind !== "checkout_completed") throw error;
			await this.gateway().cancelSubscription(event.subscriptionId);
			await this.billing.applyWebhookEvent(processed, null, null);
			await this.recordDuplicateCancelled(event);
		}
	}

	private webhookAuditFor(change: SubscriptionChange, createdAt: string): WebhookAuditEntry {
		return { id: crypto.randomUUID(), actorUserId: stripeWebhookActorId, action: webhookAuditActionOf(change), createdAt };
	}

	private async recordDuplicateCancelled(event: BillingEvent & { kind: "checkout_completed" }) {
		const plan = await this.billing.findPlanById(event.planId);
		await recordAuditLog(
			this.auditLogs,
			{
				tenantId: event.tenantId,
				actorUserId: stripeWebhookActorId,
				action: "billing.duplicate_subscription_cancelled",
				targetType: "subscription",
				targetId: event.subscriptionId,
				targetLabel: plan?.name ?? event.planId,
			},
			this.clock,
		);
	}

	private async changeFor(event: BillingEvent, updatedAt: string): Promise<SubscriptionChange | null> {
		switch (event.kind) {
			case "checkout_completed": {
				const live = await this.billing.findLiveSubscriptionByTenant(event.tenantId);
				if (live && live.stripeSubscriptionId !== event.subscriptionId) {
					await this.gateway().cancelSubscription(event.subscriptionId);
					await this.recordDuplicateCancelled(event);
					return null;
				}
				const plan = await this.billing.findPlanById(event.planId);
				if (!plan) throw new Error(`plan ${event.planId} is not in the plans table`);
				const snapshot = await this.gateway().retrieveSubscription(event.subscriptionId);
				if (snapshot.ended) return null;
				const subscription: Subscription = {
					stripeSubscriptionId: snapshot.subscriptionId,
					tenantId: event.tenantId,
					planId: plan.id,
					stripeCustomerId: snapshot.customerId,
					status: snapshot.paid ? "active" : "payment_failed",
					cancelAtPeriodEnd: snapshot.cancelAtPeriodEnd,
					currentPeriodEnd: isoFromSeconds(snapshot.currentPeriodEndSeconds),
					endedAt: null,
					lastEventCreated: event.createdSeconds,
					createdAt: updatedAt,
					updatedAt,
				};
				return { kind: "start", subscription };
			}
			case "invoice_paid":
				return { kind: "payment_recovered", subscriptionId: event.subscriptionId, eventCreatedSeconds: event.createdSeconds, updatedAt };
			case "invoice_payment_failed":
				return { kind: "payment_failed", subscriptionId: event.subscriptionId, eventCreatedSeconds: event.createdSeconds, updatedAt };
			case "subscription_updated":
				return {
					kind: "schedule_changed",
					subscriptionId: event.subscription.subscriptionId,
					eventCreatedSeconds: event.createdSeconds,
					updatedAt,
					cancelAtPeriodEnd: event.subscription.cancelAtPeriodEnd,
					currentPeriodEnd: isoFromSeconds(event.subscription.currentPeriodEndSeconds),
				};
			case "subscription_deleted":
				return {
					kind: "ended",
					subscriptionId: event.subscription.subscriptionId,
					eventCreatedSeconds: event.createdSeconds,
					updatedAt,
					cancelAtPeriodEnd: event.subscription.cancelAtPeriodEnd,
					currentPeriodEnd: isoFromSeconds(event.subscription.currentPeriodEndSeconds),
					endedAt: isoFromSeconds(event.subscription.endedAtSeconds ?? event.createdSeconds),
				};
		}
	}

	private requireAppUrl() {
		if (this.publicAppUrl === null || this.publicAppUrl === "") throw new DomainError("billing_not_configured", [], { setting: "PUBLIC_APP_URL" });
		return this.publicAppUrl;
	}
}

const toStatusSubscription = (subscription: Subscription): NonNullable<BillingStatusResponse["subscription"]> => ({
	status: subscription.status,
	planId: subscription.planId,
	cancelAtPeriodEnd: subscription.cancelAtPeriodEnd,
	currentPeriodEnd: subscription.currentPeriodEnd,
	endedAt: subscription.endedAt,
});
