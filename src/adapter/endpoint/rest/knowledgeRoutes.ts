import { isPaidAccessGateEnabled } from "../../../domain/policy/billingPolicy";
import { KnowledgeQuestionUseCase } from "../../../domain/usecase/KnowledgeQuestionUseCase";
import { KnowledgeSourceUseCase } from "../../../domain/usecase/KnowledgeSourceUseCase";
import { WorkersAiAnswerGenerator } from "../../answer/WorkersAiAnswerGenerator";
import { CloudflareWebPageFetcher } from "../../fetch/CloudflareWebPageFetcher";
import { D1BillingRepository } from "../../repository/D1BillingRepository";
import { json, pageParameters } from "./http";
import type { TenantRoute } from "./tenantRoutes";

const sources = (request: Parameters<TenantRoute[2]>[0]) => new KnowledgeSourceUseCase(request.repositories, request.clock, new CloudflareWebPageFetcher());

const questions = (request: Parameters<TenantRoute[2]>[0]) =>
	new KnowledgeQuestionUseCase(
		request.repositories,
		request.clock,
		request.environment.AI ? new WorkersAiAnswerGenerator(request.environment.AI) : null,
		new D1BillingRepository(request.environment.DB),
		isPaidAccessGateEnabled(request.environment.PAID_ACCESS_GATE ?? null),
	);

export const knowledgeRoutes: TenantRoute[] = [
	[
		"GET",
		/^knowledge-sources$/,
		async (request) => {
			const { limit, offset } = pageParameters(request.url);
			return json(await sources(request).list(request.current, request.tenant, limit, offset));
		},
	],
	["POST", /^knowledge-sources$/, async (request) => json(await sources(request).create(request.current, request.tenant, request.input), 201)],
	[
		"POST",
		/^knowledge-sources\/([^/]+)\/refresh$/,
		async (request) => json(await sources(request).refresh(request.current, request.tenant, request.resourceId)),
	],
	["GET", /^knowledge-sources\/([^/]+)$/, async (request) => json(await sources(request).detail(request.current, request.tenant, request.resourceId))],
	[
		"GET",
		/^knowledge-sources\/([^/]+)\/versions$/,
		async (request) => {
			const { limit, offset } = pageParameters(request.url);
			return json(await sources(request).listVersions(request.current, request.tenant, request.resourceId, limit, offset));
		},
	],
	[
		"GET",
		/^knowledge-questions$/,
		async (request) => {
			const { limit, offset } = pageParameters(request.url);
			return json(await questions(request).history(request.current, request.tenant, limit, offset));
		},
	],
	["POST", /^knowledge-questions$/, async (request) => json(await questions(request).ask(request.current, request.tenant, request.input), 201)],
	["GET", /^knowledge-questions\/quota$/, async (request) => json(await questions(request).quota(request.current, request.tenant))],
];
