import type { Actor } from "../entity/Actor";
import type { Subscription } from "../entity/Subscription";

export const hasPaidAccess = (subscription: Subscription | null) => subscription?.status === "active";

/** Enforced unless the value is exactly "disabled", so a missing value never lets an unpaid tenant through. */
export const isPaidAccessGateEnabled = (value: string | undefined) => value !== "disabled";

const paymentExemptRoutes: { method: string; pattern: RegExp }[] = [
	{ method: "GET", pattern: /^\/api\/me$/ },
	{ method: "DELETE", pattern: /^\/api\/sessions\/current$/ },
	{ method: "GET", pattern: /^\/api\/tenants\/[^/]+$/ },
	{ method: "GET", pattern: /^\/api\/tenants\/[^/]+\/billing$/ },
	{ method: "POST", pattern: /^\/api\/tenants\/[^/]+\/billing\/checkout-sessions$/ },
	{ method: "POST", pattern: /^\/api\/tenants\/[^/]+\/billing\/customer-portal-sessions$/ },
];

export const isPaymentExempt = (method: string, pathname: string) =>
	paymentExemptRoutes.some((route) => route.method === method && route.pattern.test(pathname));

export const requiresPaidAccess = (actor: Actor, method: string, pathname: string) => !actor.isSuperAdmin && !isPaymentExempt(method, pathname);
