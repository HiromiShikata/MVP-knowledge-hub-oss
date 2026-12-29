import type { Plan } from "../../domain/entity/Plan";
import type { Subscription, SubscriptionStatus } from "../../domain/entity/Subscription";
import {
	type BillingRepository,
	type CheckoutSession,
	LiveSubscriptionConflictError,
	type ProcessedEvent,
	type SubscriptionChange,
	type WebhookAuditEntry,
} from "../../domain/usecase/adapter-interface/BillingRepository";

type PlanRow = {
	id: string;
	name: string;
	monthly_price_yen_including_tax: number;
	billing_interval: "month";
	question_limit_per_month: number;
	stripe_price_id: string;
};

type SubscriptionRow = {
	stripe_subscription_id: string;
	tenant_id: string;
	plan_id: string;
	stripe_customer_id: string;
	status: SubscriptionStatus;
	cancel_at_period_end: number;
	current_period_end: string;
	ended_at: string | null;
	last_event_created: number;
	created_at: string;
	updated_at: string;
};

const toPlan = (row: PlanRow): Plan => ({
	id: row.id,
	name: row.name,
	monthlyPriceYenIncludingTax: row.monthly_price_yen_including_tax,
	billingInterval: row.billing_interval,
	questionLimitPerMonth: row.question_limit_per_month,
	stripePriceId: row.stripe_price_id,
});

const toSubscription = (row: SubscriptionRow): Subscription => ({
	stripeSubscriptionId: row.stripe_subscription_id,
	tenantId: row.tenant_id,
	planId: row.plan_id,
	stripeCustomerId: row.stripe_customer_id,
	status: row.status,
	cancelAtPeriodEnd: row.cancel_at_period_end === 1,
	currentPeriodEnd: row.current_period_end,
	endedAt: row.ended_at,
	lastEventCreated: row.last_event_created,
	createdAt: row.created_at,
	updatedAt: row.updated_at,
});

export class D1BillingRepository implements BillingRepository {
	constructor(private readonly database: D1Database) {}

	async findPlanById(planId: string): Promise<Plan | null> {
		const row = await this.database.prepare("SELECT * FROM plans WHERE id=?1").bind(planId).first<PlanRow>();
		return row ? toPlan(row) : null;
	}

	async findLiveSubscriptionByTenant(tenantId: string): Promise<Subscription | null> {
		const row = await this.database
			.prepare("SELECT * FROM subscriptions WHERE tenant_id=?1 AND status IN ('active','payment_failed') LIMIT 1")
			.bind(tenantId)
			.first<SubscriptionRow>();
		return row ? toSubscription(row) : null;
	}

	async hasProcessedEvent(eventId: string): Promise<boolean> {
		return (await this.database.prepare("SELECT id FROM stripe_events WHERE id=?1").bind(eventId).first()) !== null;
	}

	async applyWebhookEvent(processed: ProcessedEvent, change: SubscriptionChange | null, audit: WebhookAuditEntry | null = null): Promise<void> {
		const statements = [
			this.database.prepare("INSERT INTO stripe_events (id,type,received_at) VALUES (?,?,?)").bind(processed.eventId, processed.kind, processed.receivedAt),
		];
		if (change) {
			statements.push(this.statementFor(change));
			// Placed right after the change so changes() reports whether that change matched a subscription row.
			if (audit) statements.push(this.auditStatement(audit, change.kind === "start" ? change.subscription.stripeSubscriptionId : change.subscriptionId));
		}
		try {
			await this.database.batch(statements);
		} catch (error) {
			if (error instanceof Error && /UNIQUE constraint failed: subscriptions\./.test(error.message)) throw new LiveSubscriptionConflictError();
			throw error;
		}
	}

	async findCheckoutSession(tenantId: string, planId: string): Promise<CheckoutSession | null> {
		const row = await this.database
			.prepare("SELECT tenant_id, plan_id, attempt_id, url, expires_at FROM checkout_sessions WHERE tenant_id=?1 AND plan_id=?2")
			.bind(tenantId, planId)
			.first<{ tenant_id: string; plan_id: string; attempt_id: string; url: string | null; expires_at: string }>();
		return row ? { tenantId: row.tenant_id, planId: row.plan_id, attemptId: row.attempt_id, url: row.url, expiresAt: row.expires_at } : null;
	}

	async reserveCheckoutSession(reservation: { tenantId: string; planId: string; attemptId: string; now: string; reservedUntil: string }): Promise<boolean> {
		const result = await this.database
			.prepare(
				`INSERT INTO checkout_sessions (tenant_id,plan_id,attempt_id,url,expires_at) VALUES (?1,?2,?3,NULL,?4)
				ON CONFLICT(tenant_id,plan_id) DO UPDATE SET attempt_id=excluded.attempt_id, url=NULL, expires_at=excluded.expires_at
				WHERE checkout_sessions.expires_at <= ?5`,
			)
			.bind(reservation.tenantId, reservation.planId, reservation.attemptId, reservation.reservedUntil, reservation.now)
			.run();
		return result.meta.changes > 0;
	}

	async completeCheckoutSession(completion: { tenantId: string; planId: string; attemptId: string; url: string; expiresAt: string }): Promise<void> {
		await this.database
			.prepare("UPDATE checkout_sessions SET url=?1, expires_at=?2 WHERE tenant_id=?3 AND plan_id=?4 AND attempt_id=?5")
			.bind(completion.url, completion.expiresAt, completion.tenantId, completion.planId, completion.attemptId)
			.run();
	}

	private auditStatement(audit: WebhookAuditEntry, subscriptionId: string) {
		return this.database
			.prepare(
				`INSERT INTO audit_logs (id,tenant_id,actor_user_id,action,target_type,target_id,target_label,created_at)
				SELECT ?1, s.tenant_id, ?2, ?3, 'subscription', s.stripe_subscription_id, p.name, ?4
				FROM subscriptions s JOIN plans p ON p.id=s.plan_id
				WHERE s.stripe_subscription_id=?5 AND changes() > 0`,
			)
			.bind(audit.id, audit.actorUserId, audit.action, audit.createdAt, subscriptionId);
	}

	private statementFor(change: SubscriptionChange) {
		switch (change.kind) {
			case "start": {
				const subscription = change.subscription;
				return this.database
					.prepare(
						`INSERT INTO subscriptions (stripe_subscription_id,tenant_id,plan_id,stripe_customer_id,status,cancel_at_period_end,current_period_end,ended_at,last_event_created,created_at,updated_at)
						VALUES (?,?,?,?,?,?,?,?,?,?,?)
						ON CONFLICT(stripe_subscription_id) DO UPDATE SET status=excluded.status, cancel_at_period_end=excluded.cancel_at_period_end, current_period_end=excluded.current_period_end, ended_at=excluded.ended_at, last_event_created=excluded.last_event_created, updated_at=excluded.updated_at
						WHERE subscriptions.last_event_created <= excluded.last_event_created`,
					)
					.bind(
						subscription.stripeSubscriptionId,
						subscription.tenantId,
						subscription.planId,
						subscription.stripeCustomerId,
						subscription.status,
						subscription.cancelAtPeriodEnd ? 1 : 0,
						subscription.currentPeriodEnd,
						subscription.endedAt,
						subscription.lastEventCreated,
						subscription.createdAt,
						subscription.updatedAt,
					);
			}
			case "payment_recovered":
				return this.database
					.prepare(
						"UPDATE subscriptions SET status=CASE WHEN status='payment_failed' THEN 'active' ELSE status END, last_event_created=?1, updated_at=?2 WHERE stripe_subscription_id=?3 AND last_event_created<=?1",
					)
					.bind(change.eventCreatedSeconds, change.updatedAt, change.subscriptionId);
			case "payment_failed":
				return this.database
					.prepare(
						"UPDATE subscriptions SET status=CASE WHEN status='active' THEN 'payment_failed' ELSE status END, last_event_created=?1, updated_at=?2 WHERE stripe_subscription_id=?3 AND last_event_created<=?1",
					)
					.bind(change.eventCreatedSeconds, change.updatedAt, change.subscriptionId);
			case "schedule_changed":
				return this.database
					.prepare(
						"UPDATE subscriptions SET cancel_at_period_end=?1, current_period_end=?2, last_event_created=?3, updated_at=?4 WHERE stripe_subscription_id=?5 AND last_event_created<=?3",
					)
					.bind(change.cancelAtPeriodEnd ? 1 : 0, change.currentPeriodEnd, change.eventCreatedSeconds, change.updatedAt, change.subscriptionId);
			case "ended":
				return this.database
					.prepare(
						"UPDATE subscriptions SET status='ended', cancel_at_period_end=?1, current_period_end=?2, ended_at=?3, last_event_created=?4, updated_at=?5 WHERE stripe_subscription_id=?6 AND last_event_created<=?4",
					)
					.bind(change.cancelAtPeriodEnd ? 1 : 0, change.currentPeriodEnd, change.endedAt, change.eventCreatedSeconds, change.updatedAt, change.subscriptionId);
		}
	}
}
