import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import type { BillingEvent } from "../../domain/entity/BillingEvent";
import type { Subscription } from "../../domain/entity/Subscription";
import { LiveSubscriptionConflictError, type SubscriptionChange } from "../../domain/usecase/adapter-interface/BillingRepository";
import type { PaymentGateway } from "../../domain/usecase/adapter-interface/PaymentGateway";
import { BillingUseCase } from "../../domain/usecase/BillingUseCase";
import { D1AuditLogRepository } from "./D1AuditLogRepository";
import { D1BillingRepository } from "./D1BillingRepository";

const repository = new D1BillingRepository(env.DB);
const at = "2026-12-28T12:00:00.000Z";
const periodEnd = "2027-01-28T12:00:00.000Z";

const subscriptionOf = (stripeSubscriptionId: string, tenantId: string, lastEventCreated: number): Subscription => ({
	stripeSubscriptionId,
	tenantId,
	planId: "plan-test",
	stripeCustomerId: `cus_${stripeSubscriptionId}`,
	status: "active",
	cancelAtPeriodEnd: false,
	currentPeriodEnd: periodEnd,
	endedAt: null,
	lastEventCreated,
	createdAt: at,
	updatedAt: at,
});

const processed = (eventId: string) => ({ eventId, kind: "test", receivedAt: at });

const statusOf = async (stripeSubscriptionId: string) =>
	(await env.DB.prepare("SELECT status FROM subscriptions WHERE stripe_subscription_id=?1").bind(stripeSubscriptionId).first<{ status: string }>())?.status;

describe("D1BillingRepository", () => {
	it("finds a plan that the plans table holds and returns null for an unknown one", async () => {
		expect(await repository.findPlanById("plan-test")).toEqual({
			id: "plan-test",
			name: "Test plan",
			monthlyPriceYenIncludingTax: 1,
			billingInterval: "month",
			questionLimitPerMonth: 10,
			stripePriceId: "price_test_example",
		});
		expect(await repository.findPlanById("plan-missing")).toBeNull();
	});

	it("returns the live subscription of a tenant seeded with an active one", async () => {
		expect(await repository.findLiveSubscriptionByTenant("tenant-example")).toMatchObject({
			stripeSubscriptionId: "sub_seed_example",
			status: "active",
			cancelAtPeriodEnd: false,
		});
	});

	it("starts a subscription and records the event in the same batch", async () => {
		await repository.applyWebhookEvent(processed("evt-start-1"), { kind: "start", subscription: subscriptionOf("sub-start-1", "tenant-start-1", 100) });
		expect(await repository.findLiveSubscriptionByTenant("tenant-start-1")).toMatchObject({ stripeSubscriptionId: "sub-start-1", status: "active" });
		expect(await repository.hasProcessedEvent("evt-start-1")).toBe(true);
		expect(await repository.hasProcessedEvent("evt-start-unknown")).toBe(false);
	});

	it("rolls back the whole batch when the event ID was already recorded, so a retry can apply it", async () => {
		await repository.applyWebhookEvent(processed("evt-dup-1"), null);
		const change: SubscriptionChange = { kind: "payment_failed", subscriptionId: "sub-start-1", eventCreatedSeconds: 200, updatedAt: at };
		await expect(repository.applyWebhookEvent(processed("evt-dup-1"), change)).rejects.toThrow();
		expect(await statusOf("sub-start-1")).toBe("active");
	});

	it("applies a payment failure, then a recovery, and ignores a stale recovery", async () => {
		await repository.applyWebhookEvent(processed("evt-seq-start"), { kind: "start", subscription: subscriptionOf("sub-seq-1", "tenant-seq-1", 100) });
		await repository.applyWebhookEvent(processed("evt-seq-failed"), {
			kind: "payment_failed",
			subscriptionId: "sub-seq-1",
			eventCreatedSeconds: 150,
			updatedAt: at,
		});
		expect(await statusOf("sub-seq-1")).toBe("payment_failed");
		await repository.applyWebhookEvent(processed("evt-seq-stale"), {
			kind: "payment_recovered",
			subscriptionId: "sub-seq-1",
			eventCreatedSeconds: 120,
			updatedAt: at,
		});
		expect(await statusOf("sub-seq-1")).toBe("payment_failed");
		await repository.applyWebhookEvent(processed("evt-seq-paid"), {
			kind: "payment_recovered",
			subscriptionId: "sub-seq-1",
			eventCreatedSeconds: 160,
			updatedAt: at,
		});
		expect(await statusOf("sub-seq-1")).toBe("active");
	});

	it("leaves another tenant's subscription unchanged when a payment failure arrives for a subscription of this tenant", async () => {
		await repository.applyWebhookEvent(processed("evt-iso-start-a"), { kind: "start", subscription: subscriptionOf("sub-iso-a", "tenant-iso-a", 100) });
		await repository.applyWebhookEvent(processed("evt-iso-start-b"), { kind: "start", subscription: subscriptionOf("sub-iso-b", "tenant-iso-b", 100) });
		await repository.applyWebhookEvent(processed("evt-iso-failed-b"), {
			kind: "payment_failed",
			subscriptionId: "sub-iso-b",
			eventCreatedSeconds: 150,
			updatedAt: at,
		});
		expect(await statusOf("sub-iso-b")).toBe("payment_failed");
		expect(await statusOf("sub-iso-a")).toBe("active");
		expect((await repository.findLiveSubscriptionByTenant("tenant-iso-a"))?.status).toBe("active");
	});

	it("does not let an older failure overwrite a newer recovery that arrived first", async () => {
		await repository.applyWebhookEvent(processed("evt-ooo-start"), { kind: "start", subscription: subscriptionOf("sub-ooo-1", "tenant-ooo-1", 100) });
		await repository.applyWebhookEvent(processed("evt-ooo-paid"), {
			kind: "payment_recovered",
			subscriptionId: "sub-ooo-1",
			eventCreatedSeconds: 300,
			updatedAt: at,
		});
		await repository.applyWebhookEvent(processed("evt-ooo-failed"), {
			kind: "payment_failed",
			subscriptionId: "sub-ooo-1",
			eventCreatedSeconds: 200,
			updatedAt: at,
		});
		expect(await statusOf("sub-ooo-1")).toBe("active");
	});

	it("records a schedule change and an ended subscription with its end time", async () => {
		await repository.applyWebhookEvent(processed("evt-end-start"), { kind: "start", subscription: subscriptionOf("sub-end-1", "tenant-end-1", 100) });
		await repository.applyWebhookEvent(processed("evt-end-schedule"), {
			kind: "schedule_changed",
			subscriptionId: "sub-end-1",
			eventCreatedSeconds: 110,
			updatedAt: at,
			cancelAtPeriodEnd: true,
			currentPeriodEnd: periodEnd,
		});
		expect(await repository.findLiveSubscriptionByTenant("tenant-end-1")).toMatchObject({ cancelAtPeriodEnd: true, lastEventCreated: 110 });
		await repository.applyWebhookEvent(processed("evt-end-deleted"), {
			kind: "ended",
			subscriptionId: "sub-end-1",
			eventCreatedSeconds: 130,
			updatedAt: at,
			cancelAtPeriodEnd: true,
			currentPeriodEnd: periodEnd,
			endedAt: "2027-01-28T12:00:00.000Z",
		});
		expect(await repository.findLiveSubscriptionByTenant("tenant-end-1")).toBeNull();
		expect(await env.DB.prepare("SELECT status, ended_at FROM subscriptions WHERE stripe_subscription_id='sub-end-1'").first()).toEqual({
			status: "ended",
			ended_at: "2027-01-28T12:00:00.000Z",
		});
	});

	it("refuses a second live subscription for the same tenant", async () => {
		await repository.applyWebhookEvent(processed("evt-two-first"), { kind: "start", subscription: subscriptionOf("sub-two-1", "tenant-two-1", 100) });
		await expect(
			repository.applyWebhookEvent(processed("evt-two-second"), { kind: "start", subscription: subscriptionOf("sub-two-2", "tenant-two-1", 100) }),
		).rejects.toThrow();
		expect(await repository.hasProcessedEvent("evt-two-second")).toBe(false);
	});

	it("allows a new subscription for a tenant whose previous one ended", async () => {
		await repository.applyWebhookEvent(processed("evt-again-first"), { kind: "start", subscription: subscriptionOf("sub-again-1", "tenant-again-1", 100) });
		await repository.applyWebhookEvent(processed("evt-again-ended"), {
			kind: "ended",
			subscriptionId: "sub-again-1",
			eventCreatedSeconds: 101,
			updatedAt: at,
			cancelAtPeriodEnd: false,
			currentPeriodEnd: periodEnd,
			endedAt: at,
		});
		await repository.applyWebhookEvent(processed("evt-again-second"), { kind: "start", subscription: subscriptionOf("sub-again-2", "tenant-again-1", 200) });
		expect(await repository.findLiveSubscriptionByTenant("tenant-again-1")).toMatchObject({ stripeSubscriptionId: "sub-again-2" });
	});
});

describe("two completed checkouts of one tenant arriving together", () => {
	const completion = (tenantId: string, eventId: string, subscriptionId: string): BillingEvent => ({
		eventId,
		createdSeconds: Date.parse(at) / 1000,
		kind: "checkout_completed",
		tenantId,
		planId: "plan-test",
		subscriptionId,
		customerId: `cus_${subscriptionId}`,
	});
	const gatewayWith = (cancelFailures: number) => {
		const cancelled: string[] = [];
		let failuresLeft = cancelFailures;
		const gateway: PaymentGateway = {
			createCheckoutSession: async () => {
				throw new Error("not used in this test");
			},
			createCustomerPortalSession: async () => {
				throw new Error("not used in this test");
			},
			retrieveSubscription: async (subscriptionId) => ({
				subscriptionId,
				customerId: `cus_${subscriptionId}`,
				paid: true,
				ended: false,
				cancelAtPeriodEnd: false,
				currentPeriodEndSeconds: Date.parse(periodEnd) / 1000,
				endedAtSeconds: null,
			}),
			cancelSubscription: async (subscriptionId) => {
				if (failuresLeft > 0) {
					failuresLeft -= 1;
					throw new Error("Stripe unavailable");
				}
				cancelled.push(subscriptionId);
			},
		};
		return { gateway, cancelled };
	};
	const billingUseCaseWith = (gateway: PaymentGateway) =>
		new BillingUseCase(repository, () => gateway, { now: () => new Date(at) }, "https://app.example.test", new D1AuditLogRepository(env.DB));
	const liveCountOf = async (tenantId: string) =>
		(
			await env.DB.prepare("SELECT count(*) AS n FROM subscriptions WHERE tenant_id=?1 AND status IN ('active','payment_failed')")
				.bind(tenantId)
				.first<{ n: number }>()
		)?.n;
	const auditActionsOf = async (tenantId: string) =>
		(await env.DB.prepare("SELECT action FROM audit_logs WHERE tenant_id=?1 ORDER BY action").bind(tenantId).all<{ action: string }>()).results.map(
			(row) => row.action,
		);

	it("rejects a second live subscription of a tenant with LiveSubscriptionConflictError and leaves its event unrecorded", async () => {
		await repository.applyWebhookEvent(processed("evt-conflict-a"), { kind: "start", subscription: subscriptionOf("sub-conflict-a", "tenant-conflict", 100) });
		await expect(
			repository.applyWebhookEvent(processed("evt-conflict-b"), { kind: "start", subscription: subscriptionOf("sub-conflict-b", "tenant-conflict", 101) }),
		).rejects.toBeInstanceOf(LiveSubscriptionConflictError);
		expect(await repository.hasProcessedEvent("evt-conflict-b")).toBe(false);
	});

	it("keeps exactly one live subscription, cancels the other, and records both events and the audit entries", async () => {
		const tenantId = "tenant-race-both";
		const { gateway, cancelled } = gatewayWith(0);
		const usecase = billingUseCaseWith(gateway);
		const results = await Promise.allSettled([
			usecase.applyWebhookEvent(completion(tenantId, "evt-race-both-a", "sub-race-both-a")),
			usecase.applyWebhookEvent(completion(tenantId, "evt-race-both-b", "sub-race-both-b")),
		]);
		expect(results.map((result) => result.status)).toEqual(["fulfilled", "fulfilled"]);
		const winner = (await repository.findLiveSubscriptionByTenant(tenantId))?.stripeSubscriptionId;
		const loser = winner === "sub-race-both-a" ? "sub-race-both-b" : "sub-race-both-a";
		expect(winner === "sub-race-both-a" || winner === "sub-race-both-b").toBe(true);
		expect(await liveCountOf(tenantId)).toBe(1);
		expect(cancelled).toEqual([loser]);
		expect(await repository.hasProcessedEvent("evt-race-both-a")).toBe(true);
		expect(await repository.hasProcessedEvent("evt-race-both-b")).toBe(true);
		expect(await auditActionsOf(tenantId)).toEqual(["billing.duplicate_subscription_cancelled", "billing.subscription_started"]);
		expect(await usecase.applyWebhookEvent(completion(tenantId, loser === "sub-race-both-a" ? "evt-race-both-a" : "evt-race-both-b", loser))).toBeUndefined();
		expect(cancelled).toEqual([loser]);
	});

	it("settles to one live subscription when the loser's cancellation failed and Stripe redelivers its event", async () => {
		const tenantId = "tenant-race-retry";
		const { gateway, cancelled } = gatewayWith(1);
		const usecase = billingUseCaseWith(gateway);
		const results = await Promise.allSettled([
			usecase.applyWebhookEvent(completion(tenantId, "evt-race-retry-a", "sub-race-retry-a")),
			usecase.applyWebhookEvent(completion(tenantId, "evt-race-retry-b", "sub-race-retry-b")),
		]);
		expect(results.map((result) => result.status).sort()).toEqual(["fulfilled", "rejected"]);
		const rejectedIndex = results.findIndex((result) => result.status === "rejected");
		const redelivered = rejectedIndex === 0 ? "evt-race-retry-a" : "evt-race-retry-b";
		const redeliveredSubscription = rejectedIndex === 0 ? "sub-race-retry-a" : "sub-race-retry-b";
		await usecase.applyWebhookEvent(completion(tenantId, redelivered, redeliveredSubscription));
		expect(await liveCountOf(tenantId)).toBe(1);
		expect(cancelled).toEqual([redeliveredSubscription]);
		expect(await repository.hasProcessedEvent(redelivered)).toBe(true);
	});
});
