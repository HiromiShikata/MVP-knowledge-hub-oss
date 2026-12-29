import { isPaidAccessGateEnabled } from "../../../domain/policy/billingPolicy";
import { AccountInvitationUseCase } from "../../../domain/usecase/AccountInvitationUseCase";
import type { Clock } from "../../../domain/usecase/adapter-interface/Clock";
import type { Repositories } from "../../../domain/usecase/adapter-interface/Repositories";
import { requirePaidAccess } from "../../../domain/usecase/BillingUseCase";
import { DomainError } from "../../../domain/usecase/DomainError";
import { SessionUseCase, toMeResponse } from "../../../domain/usecase/SessionUseCase";
import { TenantUseCase } from "../../../domain/usecase/TenantUseCase";
import { UserUseCase } from "../../../domain/usecase/UserUseCase";
import { workerClock } from "../../clock/WorkerClock";
import { reportUnexpectedError } from "../../mail/reportUnexpectedError";
import { createD1Repositories } from "../../repository/createD1Repositories";
import { D1BillingRepository } from "../../repository/D1BillingRepository";
import { type BillingEnvironment, handleBilling } from "./billingEndpoint";
import { errorResponse, json, noContent, pageParameters, readInput, sessionCookie, sessionToken } from "./http";
import { handlePasswordReset } from "./passwordReset";
import { handleStripeWebhook } from "./stripeWebhook";
import { tenantRoutes } from "./tenantRoutes";

export type ApiEnvironment = BillingEnvironment & {
	GIT_COMMIT?: string;
	EMAIL?: SendEmail;
	MAIL_SENDER_ADDRESS?: string;
	OPERATOR_EMAIL_ADDRESS?: string;
	AI?: Ai;
	PUBLIC_APP_URL?: string;
	PAID_ACCESS_GATE?: string;
	PASSWORD_RESET_ENABLED?: string;
};

const requireSameOrigin = (request: Request, url: URL) => {
	const origin = request.headers.get("origin");
	if (request.method !== "GET" && origin && origin !== url.origin) throw new DomainError("forbidden");
};

const handlePublic = async (request: Request, url: URL, repositories: Repositories, clock: Clock, environment: ApiEnvironment) => {
	if (url.pathname === "/api/stripe/webhook" && request.method === "POST") return handleStripeWebhook(request, environment, clock);
	if (url.pathname === "/api/sessions" && request.method === "POST") {
		const { token, current } = await new SessionUseCase(repositories, clock).create(await readInput(request));
		return json({ user: toMeResponse(current) }, 201, { "set-cookie": sessionCookie(request, token) });
	}
	const invitation = url.pathname.match(/^\/api\/invitations\/([^/]+)(\/acceptance)?$/);
	if (!invitation) return null;
	const invitations = new AccountInvitationUseCase(repositories, clock);
	if (!invitation[2] && request.method === "GET") return json(await invitations.get(invitation[1]));
	if (invitation[2] && request.method === "POST") {
		const { token, current } = await invitations.accept(invitation[1], await readInput(request));
		return json({ user: toMeResponse(current) }, 201, { "set-cookie": sessionCookie(request, token) });
	}
	return null;
};

const handleAuthenticated = async (request: Request, url: URL, repositories: Repositories, clock: Clock, environment: ApiEnvironment) => {
	const sessions = new SessionUseCase(repositories, clock);
	const token = sessionToken(request);
	const current = token ? await sessions.resolve(token) : null;
	if (!token || !current) throw new DomainError("unauthenticated");
	if (isPaidAccessGateEnabled(environment.PAID_ACCESS_GATE ?? null))
		await requirePaidAccess(new D1BillingRepository(environment.DB), current, request.method, url.pathname);
	const billingResponse = await handleBilling({ request, url, environment, repositories, clock, current });
	if (billingResponse) return billingResponse;
	if (url.pathname === "/api/sessions/current" && request.method === "DELETE") {
		await sessions.delete(token);
		return noContent({ "set-cookie": sessionCookie(request, "") });
	}
	if (url.pathname === "/api/me" && request.method === "GET") return json(toMeResponse(current));
	if (url.pathname === "/api/users" && request.method === "GET") {
		const items = current.tenant
			? await new UserUseCase(repositories, clock).list(current, current.tenant)
			: await new UserUseCase(repositories, clock).listAll(current);
		const { limit, offset } = pageParameters(url);
		return json({ items: items.slice(offset, offset + limit), total: items.length });
	}
	const tenants = new TenantUseCase(repositories, clock);
	if (url.pathname === "/api/tenants" && request.method === "GET") {
		const items = await tenants.list(current);
		const { limit, offset } = pageParameters(url);
		return json({ items: items.slice(offset, offset + limit), total: items.length });
	}
	if (url.pathname === "/api/tenants" && request.method === "POST") return json(await tenants.create(current, await readInput(request)), 201);
	const scoped = url.pathname.match(/^\/api\/tenants\/([^/]+)(?:\/(.*))?$/);
	if (!scoped) throw new DomainError("not_found");
	const tenant = await tenants.resolveForMember(current, decodeURIComponent(scoped[1]));
	const rest = scoped[2] ?? "";
	for (const [method, pattern, handle] of tenantRoutes) {
		const match = method === request.method ? rest.match(pattern) : null;
		if (match) return handle({ repositories, clock, current, tenant, url, input: await readInput(request), resourceId: match[1] ?? "", environment });
	}
	throw new DomainError("not_found");
};

export const handleApiRequest = async (request: Request, environment: ApiEnvironment, ctx: ExecutionContext) => {
	const url = new URL(request.url);
	try {
		requireSameOrigin(request, url);
		if (url.pathname === "/api/health") return json({ commit: environment.GIT_COMMIT ?? "local" });
		const repositories = createD1Repositories(environment.DB);
		return (
			(await handlePasswordReset(request, url, environment, ctx)) ??
			(await handlePublic(request, url, repositories, workerClock, environment)) ??
			(await handleAuthenticated(request, url, repositories, workerClock, environment))
		);
	} catch (error) {
		if (!(error instanceof DomainError)) ctx.waitUntil(reportUnexpectedError(environment, `api ${request.method}`, error));
		return errorResponse(error);
	}
};
