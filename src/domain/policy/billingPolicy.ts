import type { Actor } from "../entity/Actor";
import type { Subscription } from "../entity/Subscription";

export const hasPaidAccess = (subscription: Subscription | null) => subscription?.status === "active";

/** A feature flag: the payment gate is enforced only when the value is exactly "enabled"; unset, empty, or any other value leaves it off. */
export const isPaidAccessGateEnabled = (value: string | null) => value === "enabled";

const paymentExemptRoutes: { method: string; pattern: RegExp }[] = [
	{ method: "GET", pattern: /^\/api\/me$/ },
	{ method: "DELETE", pattern: /^\/api\/sessions\/current$/ },
	{ method: "GET", pattern: /^\/api\/tenants\/[^/]+$/ },
	{ method: "GET", pattern: /^\/api\/tenants\/[^/]+\/billing$/ },
	{ method: "POST", pattern: /^\/api\/tenants\/[^/]+\/billing\/checkout-sessions$/ },
	{ method: "POST", pattern: /^\/api\/tenants\/[^/]+\/billing\/customer-portal-sessions$/ },
	{ method: "GET", pattern: /^\/api\/tenants\/[^/]+\/data-export$/ },
];

export const isPaymentExempt = (method: string, pathname: string) =>
	paymentExemptRoutes.some((route) => route.method === method && route.pattern.test(pathname));

export const requiresPaidAccess = (actor: Actor, method: string, pathname: string) => !actor.isSuperAdmin && !isPaymentExempt(method, pathname);
