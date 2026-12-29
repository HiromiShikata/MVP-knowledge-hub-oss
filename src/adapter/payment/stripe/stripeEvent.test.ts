import { describe, expect, it } from "vitest";
import { toBillingEvent, toSubscriptionSnapshot } from "./stripeEvent";

const subscriptionObject = (overrides: Record<string, unknown> = {}) => ({
	id: "sub_1",
	object: "subscription",
	customer: "cus_1",
	status: "active",
	cancel_at_period_end: false,
	ended_at: null,
	items: { object: "list", data: [{ id: "si_1", current_period_end: 1_803_000_000 }] },
	...overrides,
});

const eventOf = (type: string, object: unknown) => ({ id: "evt_1", object: "event", type, created: 1_800_000_000, data: { object } });

describe("toSubscriptionSnapshot", () => {
	it.each([
		{ name: "active", status: "active", paid: true, ended: false },
		{ name: "past_due", status: "past_due", paid: false, ended: false },
		{ name: "incomplete", status: "incomplete", paid: false, ended: false },
		{ name: "canceled", status: "canceled", paid: false, ended: true },
		{ name: "incomplete_expired", status: "incomplete_expired", paid: false, ended: true },
	])("maps the Stripe status $name to paid $paid and ended $ended", ({ status, paid, ended }) => {
		expect(toSubscriptionSnapshot(subscriptionObject({ status }))).toMatchObject({ paid, ended });
	});

	it("reads the period end from the subscription item and the cancellation flag and end time from the subscription", () => {
		expect(toSubscriptionSnapshot(subscriptionObject({ cancel_at_period_end: true, ended_at: 1_801_000_000, status: "canceled" }))).toEqual({
			subscriptionId: "sub_1",
			customerId: "cus_1",
			paid: false,
			ended: true,
			cancelAtPeriodEnd: true,
			currentPeriodEndSeconds: 1_803_000_000,
			endedAtSeconds: 1_801_000_000,
		});
	});

	it("throws when the period end is missing", () => {
		expect(() => toSubscriptionSnapshot(subscriptionObject({ items: { data: [{}] } }))).toThrow();
	});
});

describe("toBillingEvent", () => {
	it("maps a subscription checkout completion to checkout_completed with the tenant and plan from the session", () => {
		const session = {
			id: "cs_1",
			object: "checkout.session",
			mode: "subscription",
			customer: "cus_1",
			subscription: "sub_1",
			client_reference_id: "tenant-1",
			metadata: { plan_id: "plan-1", tenant_id: "tenant-1" },
		};
		expect(toBillingEvent(eventOf("checkout.session.completed", session))).toEqual({
			kind: "checkout_completed",
			eventId: "evt_1",
			createdSeconds: 1_800_000_000,
			tenantId: "tenant-1",
			planId: "plan-1",
			subscriptionId: "sub_1",
			customerId: "cus_1",
		});
	});

	it("ignores a checkout completion that is not a subscription", () => {
		expect(toBillingEvent(eventOf("checkout.session.completed", { mode: "payment" }))).toBeNull();
	});

	it("throws when a subscription checkout completion lacks its tenant", () => {
		const session = { mode: "subscription", customer: "cus_1", subscription: "sub_1", metadata: { plan_id: "plan-1" } };
		expect(() => toBillingEvent(eventOf("checkout.session.completed", session))).toThrow();
	});

	it.each([
		{ type: "invoice.paid", kind: "invoice_paid" },
		{ type: "invoice.payment_failed", kind: "invoice_payment_failed" },
	])("maps $type to $kind through the invoice's subscription", ({ type, kind }) => {
		const invoice = { id: "in_1", parent: { type: "subscription_details", subscription_details: { subscription: "sub_1" } } };
		expect(toBillingEvent(eventOf(type, invoice))).toEqual({
			kind,
			eventId: "evt_1",
			createdSeconds: 1_800_000_000,
			subscriptionId: "sub_1",
		});
	});

	it("ignores an invoice that does not belong to a subscription", () => {
		expect(toBillingEvent(eventOf("invoice.paid", { id: "in_1", parent: null }))).toBeNull();
	});

	it.each([
		{ type: "customer.subscription.updated", kind: "subscription_updated" },
		{ type: "customer.subscription.deleted", kind: "subscription_deleted" },
	])("maps $type to $kind with the subscription snapshot", ({ type, kind }) => {
		expect(toBillingEvent(eventOf(type, subscriptionObject()))).toEqual({
			kind,
			eventId: "evt_1",
			createdSeconds: 1_800_000_000,
			subscription: {
				subscriptionId: "sub_1",
				customerId: "cus_1",
				paid: true,
				ended: false,
				cancelAtPeriodEnd: false,
				currentPeriodEndSeconds: 1_803_000_000,
				endedAtSeconds: null,
			},
		});
	});

	it.each(["charge.succeeded", "customer.created", "checkout.session.expired"])("ignores the unhandled event type %s", (type) => {
		expect(toBillingEvent(eventOf(type, {}))).toBeNull();
	});
});
