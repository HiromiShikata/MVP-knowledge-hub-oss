import type { BillingEvent, SubscriptionSnapshot } from "../../../domain/entity/BillingEvent";
import { DomainError } from "../../../domain/usecase/DomainError";

type JsonObject = Record<string, unknown>;

const asObject = (value: unknown): JsonObject => {
	if (typeof value !== "object" || value === null || Array.isArray(value)) throw new DomainError("invalid_input");
	return value as JsonObject;
};

const requireString = (value: unknown): string => {
	if (typeof value !== "string" || value === "") throw new DomainError("invalid_input");
	return value;
};

const requireNumber = (value: unknown): number => {
	if (typeof value !== "number" || !Number.isFinite(value)) throw new DomainError("invalid_input");
	return value;
};

export const toSubscriptionSnapshot = (value: unknown): SubscriptionSnapshot => {
	const subscription = asObject(value);
	const status = requireString(subscription.status);
	const items = asObject(subscription.items);
	const [firstItem] = Array.isArray(items.data) ? items.data : [];
	return {
		subscriptionId: requireString(subscription.id),
		customerId: requireString(subscription.customer),
		paid: status === "active",
		ended: status === "canceled" || status === "incomplete_expired",
		cancelAtPeriodEnd: subscription.cancel_at_period_end === true,
		currentPeriodEndSeconds: requireNumber(asObject(firstItem ?? {}).current_period_end),
		endedAtSeconds: typeof subscription.ended_at === "number" ? subscription.ended_at : null,
	};
};

const toInvoiceSubscriptionId = (invoice: JsonObject): string | null => {
	const parent = invoice.parent;
	if (typeof parent !== "object" || parent === null) return null;
	const details = (parent as JsonObject).subscription_details;
	if (typeof details !== "object" || details === null) return null;
	const subscriptionId = (details as JsonObject).subscription;
	return typeof subscriptionId === "string" && subscriptionId !== "" ? subscriptionId : null;
};

export const toBillingEvent = (value: unknown): BillingEvent | null => {
	const event = asObject(value);
	const type = requireString(event.type);
	const eventId = requireString(event.id);
	const createdSeconds = requireNumber(event.created);
	const object = asObject(asObject(event.data).object);
	switch (type) {
		case "checkout.session.completed": {
			if (object.mode !== "subscription") return null;
			const metadata = asObject(object.metadata ?? {});
			return {
				kind: "checkout_completed",
				eventId,
				createdSeconds,
				tenantId: requireString(object.client_reference_id),
				planId: requireString(metadata.plan_id),
				subscriptionId: requireString(object.subscription),
				customerId: requireString(object.customer),
			};
		}
		case "invoice.paid":
		case "invoice.payment_failed": {
			const subscriptionId = toInvoiceSubscriptionId(object);
			if (subscriptionId === null) return null;
			return {
				kind: type === "invoice.paid" ? "invoice_paid" : "invoice_payment_failed",
				eventId,
				createdSeconds,
				subscriptionId,
			};
		}
		case "customer.subscription.updated":
			return { kind: "subscription_updated", eventId, createdSeconds, subscription: toSubscriptionSnapshot(object) };
		case "customer.subscription.deleted":
			return { kind: "subscription_deleted", eventId, createdSeconds, subscription: toSubscriptionSnapshot(object) };
		default:
			return null;
	}
};
