import type { KnowledgeAnswerCitation, KnowledgeQuestion } from "../entity/Knowledge";
import type { Tenant } from "../entity/Tenant";
import { type AnswerEvidence, parseCitedAnswer } from "../policy/knowledgeAnswer";
import {
	buildSearchTerms,
	evidenceCoverage,
	maximumEvidenceDocuments,
	maximumQuestionCharacters,
	maximumSearchCandidates,
	minimumEvidenceCoverage,
	type SearchTerms,
} from "../policy/knowledgeSearch";
import { type QuestionQuotaPeriod, questionQuotaPeriodOf } from "../policy/questionQuota";
import { isWithinScope, requirePermission } from "./accessControl";
import type { AnswerGenerator } from "./adapter-interface/AnswerGenerator";
import type { BillingRepository } from "./adapter-interface/BillingRepository";
import type { Clock } from "./adapter-interface/Clock";
import type { KnowledgeCitationRecord, KnowledgeSearchHit } from "./adapter-interface/KnowledgeRepository";
import type { Repositories } from "./adapter-interface/Repositories";
import type { CurrentUser } from "./CurrentUser";
import { DomainError } from "./DomainError";
import type { Input } from "./input";
import { visibleOrganizationIds } from "./KnowledgeSourceUseCase";

export type KnowledgeCitationResponse = { number: number; sourceId: string; url: string; title: string; versionNumber: number };

export type KnowledgeQuotaResponse = { limit: number | null; used: number; remaining: number | null; resetAt: string | null };

export type KnowledgeAnswerResponse = {
	id: string;
	status: "answered" | "no_evidence";
	answer: string | null;
	citations: KnowledgeCitationResponse[];
	createdAt: string;
};

export type KnowledgeHistoryItem = {
	id: string;
	question: string;
	status: "answered" | "no_evidence";
	withheld: boolean;
	answer: string | null;
	citations: KnowledgeCitationResponse[];
	createdAt: string;
};

export const requireQuestion = (value: unknown) => {
	const question = typeof value === "string" ? value.trim() : "";
	if (question === "" || [...question].length > maximumQuestionCharacters) throw new DomainError("invalid_input");
	return question;
};

export const selectEvidence = (terms: SearchTerms, hits: KnowledgeSearchHit[]): KnowledgeSearchHit[] =>
	hits
		.map((hit, index) => ({ hit, index, coverage: evidenceCoverage(terms, hit.title, hit.body) }))
		.filter(({ coverage }) => coverage >= minimumEvidenceCoverage)
		.sort((left, right) => right.coverage - left.coverage || left.index - right.index)
		.slice(0, maximumEvidenceDocuments)
		.map(({ hit }) => hit);

export class KnowledgeQuestionUseCase {
	constructor(
		private readonly repositories: Repositories,
		private readonly clock: Clock,
		private readonly answers: AnswerGenerator | null,
		private readonly billing: BillingRepository,
		private readonly questionLimitEnabled: boolean,
	) {}

	async quota(current: CurrentUser, tenant: Tenant): Promise<KnowledgeQuotaResponse> {
		requirePermission(current, tenant, "knowledge.read");
		const plan = await this.currentPlanQuota(tenant);
		if (!plan) return { limit: null, used: 0, remaining: null, resetAt: null };
		const used = await this.repositories.knowledge.countQuestionQuota(tenant.id, plan.period);
		return { limit: plan.limit, used, remaining: Math.max(plan.limit - used, 0), resetAt: plan.period.endsAt };
	}

	async ask(current: CurrentUser, tenant: Tenant, input: Input): Promise<KnowledgeAnswerResponse> {
		requirePermission(current, tenant, "knowledge.read");
		const question = requireQuestion(input.question);
		const reservation = await this.reserveQuestion(tenant);
		let counted = false;
		try {
			const terms = buildSearchTerms(question);
			const hits = await this.repositories.knowledge.searchCurrentVersions({
				tenantId: tenant.id,
				organizationIds: visibleOrganizationIds(current.actor),
				matchQuery: terms.matchQuery,
				likeTerms: terms.likeTerms,
				limit: maximumSearchCandidates,
			});
			const evidence = selectEvidence(terms, hits);
			if (evidence.length === 0) {
				const response = await this.record(current, tenant, question, "no_evidence", null, [], []);
				counted = true;
				return response;
			}
			if (!this.answers) throw new DomainError("answer_unavailable");
			const documents: AnswerEvidence[] = evidence.map((hit, index) => ({
				number: index + 1,
				title: hit.title,
				versionNumber: hit.versionNumber,
				body: hit.body,
			}));
			const raw = await this.answers.generate({ question, documents });
			counted = true;
			const parsed = parseCitedAnswer(raw, documents.length);
			const evidenceOrganizationIds = organizationIdsOf(evidence);
			if (!parsed) return this.record(current, tenant, question, "no_evidence", null, [], evidenceOrganizationIds);
			const records = parsed.citationNumbers.map((number) => ({ number, hit: evidence[number - 1] }));
			return this.record(current, tenant, question, "answered", parsed.answer, records, evidenceOrganizationIds);
		} finally {
			if (reservation && !counted) await this.repositories.knowledge.releaseQuestionQuota(reservation.id);
		}
	}

	private async currentPlanQuota(tenant: Tenant): Promise<{ limit: number; period: QuestionQuotaPeriod } | null> {
		if (!this.questionLimitEnabled) return null;
		const subscription = await this.billing.findLiveSubscriptionByTenant(tenant.id);
		if (!subscription) return null;
		const plan = await this.billing.findPlanById(subscription.planId);
		if (!plan) throw new Error(`plan ${subscription.planId} of live subscription ${subscription.stripeSubscriptionId} is not in the plans table`);
		return {
			limit: plan.questionLimitPerMonth,
			period: questionQuotaPeriodOf(subscription.currentPeriodEnd, this.clock.now().toISOString()),
		};
	}

	private async reserveQuestion(tenant: Tenant): Promise<{ id: string } | null> {
		const plan = await this.currentPlanQuota(tenant);
		if (!plan) return null;
		const reservation = { id: crypto.randomUUID(), tenantId: tenant.id, countedAt: this.clock.now().toISOString() };
		const reserved = await this.repositories.knowledge.reserveQuestionQuota(reservation, plan.period, plan.limit);
		if (!reserved)
			throw new DomainError("question_limit_reached", [], {
				limit: plan.limit,
				used: plan.limit,
				remaining: 0,
				resetAt: plan.period.endsAt,
			});
		return reservation;
	}

	async history(current: CurrentUser, tenant: Tenant, limit: number, offset: number): Promise<{ items: KnowledgeHistoryItem[]; total: number }> {
		requirePermission(current, tenant, "knowledge.read");
		const page = await this.repositories.knowledge.listQuestionsByUser(tenant.id, current.user.id, limit, offset);
		return {
			total: page.total,
			items: page.items.map(({ question, evidenceOrganizationIds, citations }) => {
				const inScope = (organizationId: string) => isWithinScope(current.actor, tenant.id, [organizationId]);
				const visible = (evidenceOrganizationIds?.every(inScope) ?? false) && citations.every((citation) => inScope(citation.organizationId));
				if (!visible)
					return {
						id: question.id,
						question: question.question,
						status: question.status,
						withheld: true,
						answer: null,
						citations: [],
						createdAt: question.createdAt,
					};
				return {
					id: question.id,
					question: question.question,
					status: question.status,
					withheld: false,
					answer: question.answer,
					citations: citations.map(toCitationResponse),
					createdAt: question.createdAt,
				};
			}),
		};
	}

	private async record(
		current: CurrentUser,
		tenant: Tenant,
		question: string,
		status: "answered" | "no_evidence",
		answer: string | null,
		records: { number: number; hit: KnowledgeSearchHit }[],
		evidenceOrganizationIds: string[],
	): Promise<KnowledgeAnswerResponse> {
		const createdAt = this.clock.now().toISOString();
		const saved: KnowledgeQuestion = { id: crypto.randomUUID(), tenantId: tenant.id, userId: current.user.id, question, status, answer, createdAt };
		const rows: KnowledgeAnswerCitation[] = records.map(({ number, hit }) => ({
			id: crypto.randomUUID(),
			tenantId: tenant.id,
			questionId: saved.id,
			citationNumber: number,
			versionId: hit.versionId,
		}));
		await this.repositories.knowledge.insertQuestion(saved, rows, evidenceOrganizationIds);
		const citations: KnowledgeCitationResponse[] = records.map(({ number, hit }) => ({
			number,
			sourceId: hit.sourceId,
			url: hit.url,
			title: hit.title,
			versionNumber: hit.versionNumber,
		}));
		return { id: saved.id, status, answer, citations, createdAt };
	}
}

const organizationIdsOf = (documents: KnowledgeSearchHit[]): string[] => [...new Set(documents.map((document) => document.organizationId))];

const toCitationResponse = (citation: KnowledgeCitationRecord): KnowledgeCitationResponse => ({
	number: citation.citationNumber,
	sourceId: citation.sourceId,
	url: citation.url,
	title: citation.title,
	versionNumber: citation.versionNumber,
});
