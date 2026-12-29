import { describe, expect, it } from "vitest";
import type { AuditLog } from "../entity/AuditLog";
import type { BillingEvent, SubscriptionSnapshot } from "../entity/BillingEvent";
import type { Plan } from "../entity/Plan";
import type { Subscription } from "../entity/Subscription";
import type { Tenant } from "../entity/Tenant";
import {
	type BillingRepository,
	type CheckoutSession,
	LiveSubscriptionConflictError,
	type ProcessedEvent,
	type SubscriptionChange,
	type WebhookAuditEntry,
} from "./adapter-interface/BillingRepository";
import type { Clock } from "./adapter-interface/Clock";
import type { CheckoutSessionRequest, PaymentGateway, PortalSessionRequest } from "./adapter-interface/PaymentGateway";
import { BillingUseCase, requirePaidAccess, stripeWebhookActorId } from "./BillingUseCase";
import type { CurrentUser } from "./CurrentUser";
import { DomainError } from "./DomainError";

const nowIso = "2026-12-28T12:00:00.000Z";
const nowSeconds = Date.parse(nowIso) / 1000;
const periodEndSeconds = Date.parse("2027-01-28T12:00:00.000Z") / 1000;
const periodEndIso = "2027-01-28T12:00:00.000Z";
const clock: Clock = { now: () => new Date(nowIso) };
const publicAppUrl = "https://app.example.test";

const tenant: Tenant = {
	id: "tenant-1",
	slug: "tenant-1",
	name: "Example tenant",
	websiteUrl: null,
	status: "active",
	notificationEmail: null,
	createdAt: "2026-12-01T00:00:00.000Z",
};

const plan: Plan = {
	id: "plan-1",
	name: "Standard",
	monthlyPriceYenIncludingTax: 1,
	billingInterval: "month",
	questionLimitPerMonth: 10,
	stripePriceId: "price_1",
};

const ownerOf = (tenantId: string): CurrentUser => ({
	user: {
		id: "owner-1",
		tenantId,
		name: "Owner",
		email: "owner@example.test",
		passwordHash: null,
		isSuperAdmin: false,
		status: "active",
		consentedAt: null,
		createdAt: "2026-12-01T00:00:00.000Z",
	},
	tenant,
	actor: {
		userId: "owner-1",
		tenantId,
		isSuperAdmin: false,
		viewableOrganizationIds: [],
		roles: [{ id: "role-owner", isOwner: true, permissions: [] }],
	},
});

const memberOf = (tenantId: string): CurrentUser => {
	const owner = ownerOf(tenantId);
	return { ...owner, actor: { ...owner.actor, roles: [{ id: "role-member", isOwner: false, permissions: [] }] } };
};

const liveSubscription = (status: Subscription["status"]): Subscription => ({
	stripeSubscriptionId: "sub_1",
	tenantId: "tenant-1",
	planId: "plan-1",
	stripeCustomerId: "cus_1",
	status,
	cancelAtPeriodEnd: false,
	currentPeriodEnd: periodEndIso,
	endedAt: null,
	lastEventCreated: 0,
	createdAt: "2026-12-01T00:00:00.000Z",
	updatedAt: "2026-12-01T00:00:00.000Z",
});

const snapshot = (overrides: Partial<SubscriptionSnapshot> = {}): SubscriptionSnapshot => ({
	subscriptionId: "sub_1",
	customerId: "cus_1",
	paid: true,
	ended: false,
	cancelAtPeriodEnd: false,
	currentPeriodEndSeconds: periodEndSeconds,
	endedAtSeconds: null,
	...overrides,
});

type Recorded = { processed: ProcessedEvent; change: SubscriptionChange | null };

const createFakes = (
	options: {
		publicAppUrl?: string | null;
		live?: Subscription | null;
		plan?: Plan | null;
		processed?: string[];
		snapshot?: SubscriptionSnapshot;
		checkoutSession?: CheckoutSession;
		reservationRace?: CheckoutSession;
		conflictOnStart?: boolean;
		cancelFailures?: number;
	} = {},
) => {
	let currentIso = nowIso;
	const recorded: Recorded[] = [];
	const webhookAudits: (WebhookAuditEntry | null)[] = [];
	const auditLogs: AuditLog[] = [];
	const checkouts: CheckoutSessionRequest[] = [];
	const portals: PortalSessionRequest[] = [];
	const retrieved: string[] = [];
	const cancelled: string[] = [];
	const processedIds = new Set(options.processed ?? []);
	const checkoutSessions = new Map<string, CheckoutSession>(
		options.checkoutSession ? [[`${options.checkoutSession.tenantId}:${options.checkoutSession.planId}`, options.checkoutSession]] : [],
	);
	let cancelFailuresLeft = options.cancelFailures ?? 0;
	const billing: BillingRepository = {
		findPlanById: async () => (options.plan === undefined ? plan : options.plan),
		findLiveSubscriptionByTenant: async () => (options.live === undefined ? null : options.live),
		hasProcessedEvent: async (eventId) => processedIds.has(eventId),
		applyWebhookEvent: async (processed, change, audit) => {
			if (options.conflictOnStart && change?.kind === "start") throw new LiveSubscriptionConflictError();
			recorded.push({ processed, change });
			webhookAudits.push(audit ?? null);
		},
		findCheckoutSession: async (tenantId, planId) => checkoutSessions.get(`${tenantId}:${planId}`) ?? null,
		reserveCheckoutSession: async ({ tenantId, planId, attemptId, now, reservedUntil }) => {
			const key = `${tenantId}:${planId}`;
			const existing = checkoutSessions.get(key);
			if (existing && existing.expiresAt > now) return false;
			if (options.reservationRace) {
				checkoutSessions.set(key, options.reservationRace);
				return false;
			}
			checkoutSessions.set(key, { tenantId, planId, attemptId, url: null, expiresAt: reservedUntil });
			return true;
		},
		completeCheckoutSession: async ({ tenantId, planId, attemptId, url, expiresAt }) => {
			const key = `${tenantId}:${planId}`;
			const existing = checkoutSessions.get(key);
			if (existing?.attemptId === attemptId) checkoutSessions.set(key, { ...existing, url, expiresAt });
		},
	};
	const gateway: PaymentGateway = {
		createCheckoutSession: async (request) => {
			checkouts.push(request);
			return { url: `https://checkout.example.test/cs_${checkouts.length}` };
		},
		createCustomerPortalSession: async (request) => {
			portals.push(request);
			return { url: "https://portal.example.test/bps_1" };
		},
		retrieveSubscription: async (subscriptionId) => {
			retrieved.push(subscriptionId);
			return options.snapshot ?? snapshot();
		},
		cancelSubscription: async (subscriptionId) => {
			if (cancelFailuresLeft > 0) {
				cancelFailuresLeft -= 1;
				throw new Error("Stripe unavailable");
			}
			cancelled.push(subscriptionId);
		},
	};
	const auditLogRepository = {
		insert: async (log: AuditLog) => {
			auditLogs.push(log);
		},
		listByTenant: async () => ({ items: [], total: 0 }),
	};
	const useClock: Clock = { now: () => new Date(currentIso) };
	const usecase = new BillingUseCase(
		billing,
		() => gateway,
		useClock,
		options.publicAppUrl === undefined ? publicAppUrl : options.publicAppUrl,
		auditLogRepository,
	);
	return {
		usecase,
		recorded,
		webhookAudits,
		auditLogs,
		checkouts,
		portals,
		retrieved,
		cancelled,
		setNow: (iso: string) => {
			currentIso = iso;
		},
	};
};

const base = { eventId: "evt_1", createdSeconds: nowSeconds };
const processedAt = { eventId: "evt_1", receivedAt: nowIso };

describe("BillingUseCase without PUBLIC_APP_URL", () => {
	it.each([
		{ name: "is unset", publicAppUrl: null },
		{ name: "is empty", publicAppUrl: "" },
	])("refuses a checkout with billing_not_configured naming only PUBLIC_APP_URL when it $name", async ({ publicAppUrl: value }) => {
		const { usecase, checkouts } = createFakes({ publicAppUrl: value });
		const thrown = await usecase.createCheckoutSession(ownerOf("tenant-1"), tenant, { planId: "plan-1" }).catch((error: unknown) => error);
		expect(thrown).toBeInstanceOf(DomainError);
		expect(thrown).toMatchObject({ code: "billing_not_configured", values: { setting: "PUBLIC_APP_URL" } });
		expect(checkouts).toEqual([]);
	});

	it("refuses a customer portal with billing_not_configured naming only PUBLIC_APP_URL", async () => {
		const { usecase, portals } = createFakes({ live: liveSubscription("active"), publicAppUrl: null });
		const thrown = await usecase.createCustomerPortalSession(ownerOf("tenant-1"), tenant).catch((error: unknown) => error);
		expect(thrown).toBeInstanceOf(DomainError);
		expect(thrown).toMatchObject({ code: "billing_not_configured", values: { setting: "PUBLIC_APP_URL" } });
		expect(portals).toEqual([]);
	});
});

describe("BillingUseCase.createCheckoutSession", () => {
	it("creates a card-only subscription checkout for the plan of the tenant's owner", async () => {
		const { usecase, checkouts } = createFakes();

		expect(await usecase.createCheckoutSession(ownerOf("tenant-1"), tenant, { planId: "plan-1" })).toEqual({
			url: "https://checkout.example.test/cs_1",
		});
		expect(checkouts).toEqual([
			expect.objectContaining({
				tenantId: "tenant-1",
				planId: "plan-1",
				stripePriceId: "price_1",
				successUrl: `${publicAppUrl}/billing/success`,
				cancelUrl: `${publicAppUrl}/billing/cancel`,
			}),
		]);
		expect(checkouts[0].idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);
	});

	it.each([
		{ name: "a member who is not an owner", current: () => memberOf("tenant-1"), live: null, plan, error: "forbidden" },
		{ name: "an owner of another tenant", current: () => ownerOf("tenant-2"), live: null, plan, error: "forbidden" },
		{
			name: "a tenant that already has a live subscription",
			current: () => ownerOf("tenant-1"),
			live: liveSubscription("active"),
			plan,
			error: "already_subscribed",
		},
		{
			name: "a tenant whose subscription is in payment failure",
			current: () => ownerOf("tenant-1"),
			live: liveSubscription("payment_failed"),
			plan,
			error: "already_subscribed",
		},
		{ name: "an unknown plan", current: () => ownerOf("tenant-1"), live: null, plan: null, error: "not_found" },
	])("refuses $name with $error", async ({ current, live, plan: knownPlan, error }) => {
		const { usecase, checkouts } = createFakes({ live, plan: knownPlan });

		await expect(usecase.createCheckoutSession(current(), tenant, { planId: "plan-1" })).rejects.toMatchObject({ code: error });
		expect(checkouts).toEqual([]);
	});
});

describe("BillingUseCase.createCustomerPortalSession", () => {
	it("opens the portal for the Stripe customer of the live subscription", async () => {
		const { usecase, portals } = createFakes({ live: liveSubscription("active") });

		expect(await usecase.createCustomerPortalSession(ownerOf("tenant-1"), tenant)).toEqual({ url: "https://portal.example.test/bps_1" });
		expect(portals).toEqual([expect.objectContaining({ stripeCustomerId: "cus_1", returnUrl: `${publicAppUrl}/billing` })]);
	});

	it("refuses a member who is not an owner", async () => {
		const { usecase, portals } = createFakes({ live: liveSubscription("active") });
		await expect(usecase.createCustomerPortalSession(memberOf("tenant-1"), tenant)).rejects.toMatchObject({ code: "forbidden" });
		expect(portals).toEqual([]);
	});

	it("reports a tenant without a live subscription", async () => {
		const { usecase } = createFakes({ live: null });
		await expect(usecase.createCustomerPortalSession(ownerOf("tenant-1"), tenant)).rejects.toMatchObject({ code: "subscription_not_found" });
	});
});

describe("BillingUseCase.status", () => {
	it.each([
		{ name: "no subscription", live: null, paidAccess: false },
		{ name: "an active subscription", live: liveSubscription("active"), paidAccess: true },
		{ name: "a payment failure", live: liveSubscription("payment_failed"), paidAccess: false },
	])("reports paidAccess $paidAccess for $name", async ({ live, paidAccess }) => {
		const { usecase } = createFakes({ live });
		const status = await usecase.status(tenant);
		expect(status.paidAccess).toBe(paidAccess);
		expect(status.subscription === null).toBe(live === null);
	});
});

describe("BillingUseCase.applyWebhookEvent", () => {
	it("starts an active subscription from a completed checkout when Stripe reports it paid", async () => {
		const { usecase, recorded, retrieved } = createFakes({ snapshot: snapshot({ paid: true }) });
		const event: BillingEvent = { ...base, kind: "checkout_completed", tenantId: "tenant-1", planId: "plan-1", subscriptionId: "sub_1", customerId: "cus_1" };

		await usecase.applyWebhookEvent(event);

		expect(retrieved).toEqual(["sub_1"]);
		expect(recorded).toEqual([
			{
				processed: { ...processedAt, kind: "checkout_completed" },
				change: {
					kind: "start",
					subscription: {
						stripeSubscriptionId: "sub_1",
						tenantId: "tenant-1",
						planId: "plan-1",
						stripeCustomerId: "cus_1",
						status: "active",
						cancelAtPeriodEnd: false,
						currentPeriodEnd: periodEndIso,
						endedAt: null,
						lastEventCreated: nowSeconds,
						createdAt: nowIso,
						updatedAt: nowIso,
					},
				},
			},
		]);
	});

	it("starts the subscription in payment failure when the first payment is not yet made", async () => {
		const { usecase, recorded } = createFakes({ snapshot: snapshot({ paid: false }) });
		await usecase.applyWebhookEvent({
			...base,
			kind: "checkout_completed",
			tenantId: "tenant-1",
			planId: "plan-1",
			subscriptionId: "sub_1",
			customerId: "cus_1",
		});
		expect(recorded[0].change).toMatchObject({ kind: "start", subscription: { status: "payment_failed" } });
	});

	it("cancels a second subscription completed for a tenant that already has a live one, and records the event without a change", async () => {
		const { usecase, recorded, retrieved, cancelled } = createFakes({ live: liveSubscription("active") });
		await usecase.applyWebhookEvent({
			...base,
			kind: "checkout_completed",
			tenantId: "tenant-1",
			planId: "plan-1",
			subscriptionId: "sub_2",
			customerId: "cus_2",
		});
		expect(cancelled).toEqual(["sub_2"]);
		expect(retrieved).toEqual([]);
		expect(recorded).toEqual([{ processed: { ...processedAt, kind: "checkout_completed" }, change: null }]);
	});

	it("records a checkout for a subscription Stripe already ended without starting it", async () => {
		const { usecase, recorded } = createFakes({ snapshot: snapshot({ paid: false, ended: true }) });
		await usecase.applyWebhookEvent({
			...base,
			kind: "checkout_completed",
			tenantId: "tenant-1",
			planId: "plan-1",
			subscriptionId: "sub_1",
			customerId: "cus_1",
		});
		expect(recorded).toEqual([{ processed: { ...processedAt, kind: "checkout_completed" }, change: null }]);
	});

	it.each([
		{
			name: "an invoice payment failure",
			event: { kind: "invoice_payment_failed", subscriptionId: "sub_1" } as const,
			change: { kind: "payment_failed", subscriptionId: "sub_1", eventCreatedSeconds: nowSeconds, updatedAt: nowIso },
		},
		{
			name: "an invoice payment",
			event: { kind: "invoice_paid", subscriptionId: "sub_1" } as const,
			change: { kind: "payment_recovered", subscriptionId: "sub_1", eventCreatedSeconds: nowSeconds, updatedAt: nowIso },
		},
	])("records $name as a status change", async ({ event, change }) => {
		const { usecase, recorded } = createFakes();
		await usecase.applyWebhookEvent({ ...base, ...event });
		expect(recorded).toEqual([{ processed: { ...processedAt, kind: event.kind }, change }]);
	});

	it("records a subscription update with the cancellation reservation and the period end", async () => {
		const { usecase, recorded } = createFakes();
		await usecase.applyWebhookEvent({
			...base,
			kind: "subscription_updated",
			subscription: snapshot({ cancelAtPeriodEnd: true }),
		});
		expect(recorded).toEqual([
			{
				processed: { ...processedAt, kind: "subscription_updated" },
				change: {
					kind: "schedule_changed",
					subscriptionId: "sub_1",
					eventCreatedSeconds: nowSeconds,
					updatedAt: nowIso,
					cancelAtPeriodEnd: true,
					currentPeriodEnd: periodEndIso,
				},
			},
		]);
	});

	it("records a subscription deletion with the time it ended", async () => {
		const endedSeconds = nowSeconds + 5;
		const { usecase, recorded } = createFakes();
		await usecase.applyWebhookEvent({
			...base,
			kind: "subscription_deleted",
			subscription: snapshot({ ended: true, paid: false, endedAtSeconds: endedSeconds }),
		});
		expect(recorded[0].change).toEqual({
			kind: "ended",
			subscriptionId: "sub_1",
			eventCreatedSeconds: nowSeconds,
			updatedAt: nowIso,
			cancelAtPeriodEnd: false,
			currentPeriodEnd: periodEndIso,
			endedAt: new Date(endedSeconds * 1000).toISOString(),
		});
	});

	it("does nothing for an event whose ID was already processed", async () => {
		const { usecase, recorded, retrieved } = createFakes({ processed: ["evt_1"] });
		await usecase.applyWebhookEvent({
			...base,
			kind: "checkout_completed",
			tenantId: "tenant-1",
			planId: "plan-1",
			subscriptionId: "sub_1",
			customerId: "cus_1",
		});
		expect(recorded).toEqual([]);
		expect(retrieved).toEqual([]);
	});

	it("propagates a failure of the repository so the webhook can be retried", async () => {
		const billing: BillingRepository = {
			findPlanById: async () => plan,
			findLiveSubscriptionByTenant: async () => null,
			hasProcessedEvent: async () => false,
			applyWebhookEvent: async () => {
				throw new Error("database unavailable");
			},
			findCheckoutSession: async () => null,
			reserveCheckoutSession: async () => true,
			completeCheckoutSession: async () => {},
		};
		const gateway = { retrieveSubscription: async () => snapshot() } as unknown as PaymentGateway;
		const usecase = new BillingUseCase(billing, () => gateway, clock, publicAppUrl, {
			insert: async () => {},
			listByTenant: async () => ({ items: [], total: 0 }),
		});
		await expect(usecase.applyWebhookEvent({ ...base, kind: "invoice_paid", subscriptionId: "sub_1" })).rejects.toThrow("database unavailable");
	});
});

describe("BillingUseCase checkout session reuse", () => {
	it("returns the same checkout session to repeated presses for the same plan", async () => {
		const { usecase, checkouts } = createFakes();
		const first = await usecase.createCheckoutSession(ownerOf("tenant-1"), tenant, { planId: "plan-1" });
		const second = await usecase.createCheckoutSession(ownerOf("tenant-1"), tenant, { planId: "plan-1" });
		expect(second).toEqual(first);
		expect(checkouts).toHaveLength(1);
	});

	it("creates a new checkout session with a new key once the stored one has expired", async () => {
		const { usecase, checkouts, setNow } = createFakes();
		await usecase.createCheckoutSession(ownerOf("tenant-1"), tenant, { planId: "plan-1" });
		setNow("2026-12-29T12:00:00.000Z");
		expect(await usecase.createCheckoutSession(ownerOf("tenant-1"), tenant, { planId: "plan-1" })).toEqual({
			url: "https://checkout.example.test/cs_2",
		});
		expect(checkouts).toHaveLength(2);
		expect(checkouts[1].idempotencyKey).not.toBe(checkouts[0].idempotencyKey);
	});

	it("creates a session when the reservation of an abandoned attempt has expired", async () => {
		const { usecase, checkouts } = createFakes({
			checkoutSession: { tenantId: "tenant-1", planId: "plan-1", attemptId: "abandoned", url: null, expiresAt: "2026-12-28T11:00:00.000Z" },
		});
		expect(await usecase.createCheckoutSession(ownerOf("tenant-1"), tenant, { planId: "plan-1" })).toEqual({
			url: "https://checkout.example.test/cs_1",
		});
		expect(checkouts).toHaveLength(1);
	});

	it("reuses the attempt of a checkout session that is still being created", async () => {
		const { usecase, checkouts } = createFakes({
			checkoutSession: { tenantId: "tenant-1", planId: "plan-1", attemptId: "in-flight", url: null, expiresAt: "2026-12-28T12:05:00.000Z" },
		});
		expect(await usecase.createCheckoutSession(ownerOf("tenant-1"), tenant, { planId: "plan-1" })).toEqual({
			url: "https://checkout.example.test/cs_1",
		});
		expect(checkouts).toEqual([expect.objectContaining({ idempotencyKey: "in-flight" })]);
	});

	it("reuses the stored attempt after losing the checkout reservation race", async () => {
		const { usecase, checkouts } = createFakes({
			reservationRace: { tenantId: "tenant-1", planId: "plan-1", attemptId: "raced-attempt", url: null, expiresAt: "2026-12-28T12:05:00.000Z" },
		});
		expect(await usecase.createCheckoutSession(ownerOf("tenant-1"), tenant, { planId: "plan-1" })).toEqual({
			url: "https://checkout.example.test/cs_1",
		});
		expect(checkouts).toEqual([expect.objectContaining({ idempotencyKey: "raced-attempt" })]);
	});

	it("records one checkout creation in the audit log and not the reuse of the session", async () => {
		const { usecase, auditLogs } = createFakes();
		await usecase.createCheckoutSession(ownerOf("tenant-1"), tenant, { planId: "plan-1" });
		await usecase.createCheckoutSession(ownerOf("tenant-1"), tenant, { planId: "plan-1" });
		expect(auditLogs).toEqual([
			expect.objectContaining({
				tenantId: "tenant-1",
				actorUserId: "owner-1",
				action: "billing.checkout_started",
				targetType: "tenant",
				targetId: "tenant-1",
				targetLabel: "Example tenant",
			}),
		]);
	});

	it("records the customer portal opening in the audit log", async () => {
		const { usecase, auditLogs } = createFakes({ live: liveSubscription("active") });
		await usecase.createCustomerPortalSession(ownerOf("tenant-1"), tenant);
		expect(auditLogs).toEqual([expect.objectContaining({ tenantId: "tenant-1", actorUserId: "owner-1", action: "billing.portal_opened" })]);
	});
});

describe("BillingUseCase webhook audit and concurrent completions", () => {
	it.each([
		{
			name: "a completed checkout",
			event: { kind: "checkout_completed", tenantId: "tenant-1", planId: "plan-1", subscriptionId: "sub_1", customerId: "cus_1" },
			action: "billing.subscription_started",
		},
		{ name: "a payment failure", event: { kind: "invoice_payment_failed", subscriptionId: "sub_1" }, action: "billing.subscription_suspended" },
		{ name: "a payment", event: { kind: "invoice_paid", subscriptionId: "sub_1" }, action: "billing.subscription_resumed" },
		{
			name: "a schedule update",
			event: { kind: "subscription_updated", subscription: snapshot({ cancelAtPeriodEnd: true }) },
			action: "billing.subscription_schedule_changed",
		},
		{
			name: "a deletion",
			event: { kind: "subscription_deleted", subscription: snapshot({ ended: true, paid: false }) },
			action: "billing.subscription_ended",
		},
	])("gives $name a webhook audit entry naming the system actor", async ({ event, action }) => {
		const { usecase, webhookAudits } = createFakes();
		await usecase.applyWebhookEvent({ ...base, ...event } as BillingEvent);
		expect(webhookAudits).toEqual([expect.objectContaining({ actorUserId: stripeWebhookActorId, action })]);
	});

	const secondCompletion: BillingEvent = {
		...base,
		eventId: "evt_2",
		kind: "checkout_completed",
		tenantId: "tenant-1",
		planId: "plan-1",
		subscriptionId: "sub_2",
		customerId: "cus_2",
	};

	it("cancels the second subscription when the repository reports a live conflict, and records the event without a change", async () => {
		const { usecase, recorded, cancelled, webhookAudits, auditLogs } = createFakes({ conflictOnStart: true });
		await usecase.applyWebhookEvent(secondCompletion);
		expect(cancelled).toEqual(["sub_2"]);
		expect(recorded).toEqual([{ processed: { eventId: "evt_2", kind: "checkout_completed", receivedAt: nowIso }, change: null }]);
		expect(webhookAudits).toEqual([null]);
		expect(auditLogs).toEqual([
			expect.objectContaining({
				tenantId: "tenant-1",
				actorUserId: stripeWebhookActorId,
				action: "billing.duplicate_subscription_cancelled",
				targetId: "sub_2",
			}),
		]);
	});

	it("cancels the second subscription on redelivery when its first cancellation failed", async () => {
		const { usecase, recorded, cancelled } = createFakes({ conflictOnStart: true, cancelFailures: 1 });
		await expect(usecase.applyWebhookEvent(secondCompletion)).rejects.toThrow("Stripe unavailable");
		expect(recorded).toEqual([]);
		await usecase.applyWebhookEvent(secondCompletion);
		expect(cancelled).toEqual(["sub_2"]);
		expect(recorded).toEqual([{ processed: { eventId: "evt_2", kind: "checkout_completed", receivedAt: nowIso }, change: null }]);
	});
});

describe("requirePaidAccess", () => {
	const billingWith = (live: Subscription | null): BillingRepository => ({
		findPlanById: async () => null,
		findLiveSubscriptionByTenant: async () => live,
		hasProcessedEvent: async () => false,
		applyWebhookEvent: async () => {},
		findCheckoutSession: async () => null,
		reserveCheckoutSession: async () => true,
		completeCheckoutSession: async () => {},
	});

	it.each([
		{
			name: "an active tenant on a business route",
			current: () => memberOf("tenant-1"),
			live: liveSubscription("active"),
			method: "GET",
			pathname: "/api/users",
			error: null,
		},
		{
			name: "a tenant in payment failure on a business route",
			current: () => memberOf("tenant-1"),
			live: liveSubscription("payment_failed"),
			method: "GET",
			pathname: "/api/users",
			error: "payment_required",
		},
		{
			name: "a tenant without subscription on a business route",
			current: () => memberOf("tenant-1"),
			live: null,
			method: "POST",
			pathname: "/api/tenants/tenant-1/users",
			error: "payment_required",
		},
		{
			name: "a tenant without subscription on the own profile",
			current: () => memberOf("tenant-1"),
			live: null,
			method: "GET",
			pathname: "/api/me",
			error: null,
		},
		{
			name: "a tenant without subscription on the billing status",
			current: () => memberOf("tenant-1"),
			live: null,
			method: "GET",
			pathname: "/api/tenants/tenant-1/billing",
			error: null,
		},
		{
			name: "a super admin without subscription",
			current: () => ({ ...memberOf("tenant-1"), actor: { ...memberOf("tenant-1").actor, isSuperAdmin: true } }),
			live: null,
			method: "GET",
			pathname: "/api/users",
			error: null,
		},
	])("allows or refuses $name", async ({ current, live, method, pathname, error }) => {
		const attempt = requirePaidAccess(billingWith(live), current(), method, pathname);
		if (error === null) {
			await expect(attempt).resolves.toBeUndefined();
		} else {
			await expect(attempt).rejects.toBeInstanceOf(DomainError);
			await expect(attempt).rejects.toMatchObject({ code: error });
		}
	});
});
