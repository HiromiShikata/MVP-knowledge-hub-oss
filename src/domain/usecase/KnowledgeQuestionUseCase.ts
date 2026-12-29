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
import { isWithinScope, requirePermission } from "./accessControl";
import type { AnswerGenerator } from "./adapter-interface/AnswerGenerator";
import type { Clock } from "./adapter-interface/Clock";
import type { KnowledgeCitationRecord, KnowledgeSearchHit } from "./adapter-interface/KnowledgeRepository";
import type { Repositories } from "./adapter-interface/Repositories";
import type { CurrentUser } from "./CurrentUser";
import { DomainError } from "./DomainError";
import type { Input } from "./input";
import { visibleOrganizationIds } from "./KnowledgeSourceUseCase";

export type KnowledgeCitationResponse = { number: number; sourceId: string; url: string; title: string; versionNumber: number };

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
	) {}

	async ask(current: CurrentUser, tenant: Tenant, input: Input): Promise<KnowledgeAnswerResponse> {
		requirePermission(current, tenant, "knowledge.read");
		const question = requireQuestion(input.question);
		const terms = buildSearchTerms(question);
		const hits = await this.repositories.knowledge.searchCurrentVersions({
			tenantId: tenant.id,
			organizationIds: visibleOrganizationIds(current.actor),
			matchQuery: terms.matchQuery,
			likeTerms: terms.likeTerms,
			limit: maximumSearchCandidates,
		});
		const evidence = selectEvidence(terms, hits);
		if (evidence.length === 0) return this.record(current, tenant, question, "no_evidence", null, []);
		if (!this.answers) throw new DomainError("answer_unavailable");
		const documents: AnswerEvidence[] = evidence.map((hit, index) => ({
			number: index + 1,
			title: hit.title,
			versionNumber: hit.versionNumber,
			body: hit.body,
		}));
		const raw = await this.answers.generate({ question, documents });
		const parsed = parseCitedAnswer(raw, documents.length);
		if (!parsed) return this.record(current, tenant, question, "no_evidence", null, []);
		const records = parsed.citationNumbers.map((number) => ({ number, hit: evidence[number - 1] }));
		return this.record(current, tenant, question, "answered", parsed.answer, records);
	}

	async history(current: CurrentUser, tenant: Tenant, limit: number, offset: number): Promise<{ items: KnowledgeHistoryItem[]; total: number }> {
		requirePermission(current, tenant, "knowledge.read");
		const page = await this.repositories.knowledge.listQuestionsByUser(tenant.id, current.user.id, limit, offset);
		return {
			total: page.total,
			items: page.items.map(({ question, citations }) => {
				const visible = citations.every((citation) => isWithinScope(current.actor, tenant.id, [citation.organizationId]));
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
		await this.repositories.knowledge.insertQuestion(saved, rows);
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

const toCitationResponse = (citation: KnowledgeCitationRecord): KnowledgeCitationResponse => ({
	number: citation.citationNumber,
	sourceId: citation.sourceId,
	url: citation.url,
	title: citation.title,
	versionNumber: citation.versionNumber,
});
