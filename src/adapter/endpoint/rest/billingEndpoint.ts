import type { Clock } from "../../../domain/usecase/adapter-interface/Clock";
import type { Repositories } from "../../../domain/usecase/adapter-interface/Repositories";
import { BillingUseCase } from "../../../domain/usecase/BillingUseCase";
import type { CurrentUser } from "../../../domain/usecase/CurrentUser";
import { DomainError } from "../../../domain/usecase/DomainError";
import { TenantUseCase } from "../../../domain/usecase/TenantUseCase";
import { StripePaymentGateway } from "../../payment/stripe/StripePaymentGateway";
import { D1AuditLogRepository } from "../../repository/D1AuditLogRepository";
import { D1BillingRepository } from "../../repository/D1BillingRepository";
import { json, readInput } from "./http";

export type BillingEnvironment = {
	DB: D1Database;
	STRIPE_SECRET_KEY?: string;
	STRIPE_TAX_RATE_ID?: string;
	STRIPE_WEBHOOK_SECRET?: string;
	PUBLIC_APP_URL?: string;
};

export const stripeGatewayFor = (environment: BillingEnvironment) => {
	if (!environment.STRIPE_SECRET_KEY) throw new DomainError("billing_not_configured", [], { setting: "STRIPE_SECRET_KEY" });
	if (!environment.STRIPE_TAX_RATE_ID) throw new DomainError("billing_not_configured", [], { setting: "STRIPE_TAX_RATE_ID" });
	return new StripePaymentGateway(environment.STRIPE_SECRET_KEY, environment.STRIPE_TAX_RATE_ID);
};

export const billingUseCaseFor = (environment: BillingEnvironment, clock: Clock) =>
	new BillingUseCase(
		new D1BillingRepository(environment.DB),
		() => stripeGatewayFor(environment),
		clock,
		environment.PUBLIC_APP_URL ?? null,
		new D1AuditLogRepository(environment.DB),
	);

const billingPath = /^\/api\/tenants\/([^/]+)\/billing(?:\/(checkout-sessions|customer-portal-sessions))?$/;

export const handleBilling = async ({
	request,
	url,
	environment,
	repositories,
	clock,
	current,
}: {
	request: Request;
	url: URL;
	environment: BillingEnvironment;
	repositories: Repositories;
	clock: Clock;
	current: CurrentUser;
}): Promise<Response | null> => {
	const match = url.pathname.match(billingPath);
	if (!match) return null;
	const tenant = await new TenantUseCase(repositories, clock).resolveForMember(current, decodeURIComponent(match[1]));
	const billing = billingUseCaseFor(environment, clock);
	const action = match[2];
	if (action === undefined && request.method === "GET") return json(await billing.status(tenant));
	if (action === "checkout-sessions" && request.method === "POST")
		return json(await billing.createCheckoutSession(current, tenant, await readInput(request)), 201);
	if (action === "customer-portal-sessions" && request.method === "POST") return json(await billing.createCustomerPortalSession(current, tenant), 201);
	throw new DomainError("not_found");
};
