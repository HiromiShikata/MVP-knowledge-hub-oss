import type { KnowledgeAnswerCitation, KnowledgeDocumentVersion, KnowledgeQuestion, KnowledgeSource } from "../../entity/Knowledge";
import type { QuestionQuotaPeriod } from "../../policy/questionQuota";

export type KnowledgeSourceListItem = {
	id: string;
	organizationId: string;
	organizationName: string;
	url: string;
	currentVersionNumber: number | null;
	lastFetchedAt: string | null;
	createdAt: string;
};

export type KnowledgeVersionListItem = {
	versionNumber: number;
	title: string;
	fetchedAt: string;
	isCurrent: boolean;
};

export type KnowledgeSearchHit = {
	versionId: string;
	sourceId: string;
	organizationId: string;
	url: string;
	versionNumber: number;
	title: string;
	body: string;
};

export type KnowledgeCitationRecord = {
	citationNumber: number;
	versionId: string;
	versionNumber: number;
	title: string;
	sourceId: string;
	organizationId: string;
	url: string;
};

export type KnowledgeQuestionRecord = {
	question: KnowledgeQuestion;
	/** Organizations of every document the answer was generated from; null for records saved before this was recorded. */
	evidenceOrganizationIds: string[] | null;
	citations: KnowledgeCitationRecord[];
};

export interface KnowledgeRepository {
	listSources(tenantId: string, organizationIds: string[] | null, limit: number, offset: number): Promise<{ items: KnowledgeSourceListItem[]; total: number }>;
	findSourceDetail(tenantId: string, sourceId: string): Promise<KnowledgeSourceListItem | null>;
	listVersions(tenantId: string, sourceId: string, limit: number, offset: number): Promise<{ items: KnowledgeVersionListItem[]; total: number }>;
	findSource(tenantId: string, sourceId: string): Promise<KnowledgeSource | null>;
	findSourceByOrganizationAndUrl(tenantId: string, organizationId: string, url: string): Promise<KnowledgeSource | null>;
	findCurrentVersion(sourceId: string): Promise<KnowledgeDocumentVersion | null>;
	createSource(source: KnowledgeSource, version: KnowledgeDocumentVersion): Promise<void>;
	appendVersion(source: KnowledgeSource, version: KnowledgeDocumentVersion): Promise<void>;
	touchFetched(sourceId: string, fetchedAt: string): Promise<void>;
	searchCurrentVersions(input: {
		tenantId: string;
		organizationIds: string[] | null;
		matchQuery: string | null;
		likeTerms: string[];
		limit: number;
	}): Promise<KnowledgeSearchHit[]>;
	insertQuestion(question: KnowledgeQuestion, citations: KnowledgeAnswerCitation[], evidenceOrganizationIds: string[]): Promise<void>;
	listQuestionsByUser(tenantId: string, userId: string, limit: number, offset: number): Promise<{ items: KnowledgeQuestionRecord[]; total: number }>;
	reserveQuestionQuota(entry: { id: string; tenantId: string; countedAt: string }, period: QuestionQuotaPeriod, limit: number): Promise<boolean>;
	releaseQuestionQuota(id: string): Promise<void>;
	countQuestionQuota(tenantId: string, period: QuestionQuotaPeriod): Promise<number>;
}
