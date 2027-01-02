import { isPaidAccessGateEnabled } from "../../../domain/policy/billingPolicy";
import { AccountInvitationUseCase } from "../../../domain/usecase/AccountInvitationUseCase";
import type { Clock } from "../../../domain/usecase/adapter-interface/Clock";
import type { Repositories } from "../../../domain/usecase/adapter-interface/Repositories";
import { requirePaidAccess } from "../../../domain/usecase/BillingUseCase";
import { DomainError } from "../../../domain/usecase/DomainError";
import { type LoginStart, SessionUseCase, toMeResponse } from "../../../domain/usecase/SessionUseCase";
import { SsoLoginUseCase } from "../../../domain/usecase/SsoLoginUseCase";
import { TenantUseCase } from "../../../domain/usecase/TenantUseCase";
import { TwoFactorUseCase } from "../../../domain/usecase/TwoFactorUseCase";
import { UserUseCase } from "../../../domain/usecase/UserUseCase";
import { workerClock } from "../../clock/WorkerClock";
import { WebCryptoAesGcmSecretCipher } from "../../crypto/WebCryptoAesGcmSecretCipher";
import { reportUnexpectedError } from "../../mail/reportUnexpectedError";
import { createD1Repositories } from "../../repository/createD1Repositories";
import { D1BillingRepository } from "../../repository/D1BillingRepository";
import { JoseOpenIdProvider } from "../../sso/JoseOpenIdProvider";
import { type BillingEnvironment, handleBilling } from "./billingEndpoint";
import { cookieValue, errorResponse, json, noContent, pageParameters, readInput, sessionCookie, sessionToken, ssoTransactionCookie } from "./http";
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
	SECRET_ENCRYPTION_KEY?: string;
	CONTRACT_END_ENABLED?: string;
};

const requireSameOrigin = (request: Request, url: URL) => {
	const origin = request.headers.get("origin");
	if (request.method !== "GET" && origin && origin !== url.origin) throw new DomainError("forbidden");
};

const sessionResponse = (request: Request, result: LoginStart) => {
	if (result.kind === "second_factor_required")
		return json({ secondFactorRequired: true, challengeToken: result.challengeToken, challengeExpiresAt: result.challengeExpiresAt });
	return json({ user: toMeResponse(result.current) }, 201, { "set-cookie": sessionCookie(request, result.token) });
};

const ssoLogin = (repositories: Repositories, clock: Clock, environment: ApiEnvironment) =>
	new SsoLoginUseCase(
		repositories,
		clock,
		new WebCryptoAesGcmSecretCipher(() => environment.SECRET_ENCRYPTION_KEY),
		new JoseOpenIdProvider((target, init) => fetch(target, init)),
	);

const handlePublic = async (request: Request, url: URL, repositories: Repositories, clock: Clock, environment: ApiEnvironment) => {
	if (url.pathname === "/api/stripe/webhook" && request.method === "POST") return handleStripeWebhook(request, environment, clock);
	const appOrigin = environment.PUBLIC_APP_URL?.trim() ?? null;
	if (url.pathname === "/api/sessions" && request.method === "POST")
		return sessionResponse(request, await new SessionUseCase(repositories, clock).create(await readInput(request)));
	if (url.pathname === "/api/sso/authorizations" && request.method === "POST") {
		const started = await ssoLogin(repositories, clock, environment).startAuthorization(await readInput(request), appOrigin);
		return json({ authorizationUrl: started.authorizationUrl, expiresAt: started.expiresAt }, 201, {
			"set-cookie": ssoTransactionCookie(request, started.browserToken),
		});
	}
	if (url.pathname === "/api/sso/callback" && request.method === "GET") {
		const result = await ssoLogin(repositories, clock, environment).completeAuthorization(
			{ state: url.searchParams.get("state"), code: url.searchParams.get("code"), browserToken: cookieValue(request, "sso_transaction") },
			appOrigin,
		);
		return sessionResponse(request, result);
	}
	if (url.pathname === "/api/sessions/second-factor" && request.method === "POST") {
		const result = await new TwoFactorUseCase(
			repositories,
			new WebCryptoAesGcmSecretCipher(() => environment.SECRET_ENCRYPTION_KEY),
			clock,
		).completeSecondFactorLogin(await readInput(request));
		const current = await new SessionUseCase(repositories, clock).currentUserOf(result.userId);
		if (!current) throw new DomainError("invalid_credentials");
		const token = await new SessionUseCase(repositories, clock).open(current.user);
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
	const twoFactor = new TwoFactorUseCase(repositories, new WebCryptoAesGcmSecretCipher(() => environment.SECRET_ENCRYPTION_KEY), clock);
	if (url.pathname === "/api/sessions/current" && request.method === "DELETE") {
		await sessions.delete(token);
		return noContent({ "set-cookie": sessionCookie(request, "") });
	}
	if (url.pathname === "/api/me" && request.method === "GET") return json(toMeResponse(current));
	if (url.pathname === "/api/me/two-factor" && request.method === "GET") return json(await twoFactor.status(current, current.tenant));
	if (url.pathname === "/api/me/two-factor/enrollment" && request.method === "POST") return json(await twoFactor.beginEnrollment(current), 201);
	if (url.pathname === "/api/me/two-factor/enrollment/confirmation" && request.method === "POST")
		return json(await twoFactor.confirmEnrollment(current, await readInput(request)), 201);
	if (url.pathname === "/api/me/two-factor" && request.method === "DELETE") {
		await twoFactor.disable(current, await readInput(request));
		return noContent({ "set-cookie": sessionCookie(request, "") });
	}
	if (!(url.pathname === "/api/me/two-factor" || url.pathname.startsWith("/api/me/two-factor/") || (url.pathname === "/api/me" && request.method === "GET")))
		await twoFactor.requireSetupCompleted(current, current.tenant);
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
