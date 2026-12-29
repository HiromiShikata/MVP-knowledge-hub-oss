import type { KnowledgeAnswerCitation, KnowledgeDocumentVersion, KnowledgeQuestion, KnowledgeSource } from "../../entity/Knowledge";

export type KnowledgeSourceListItem = {
	id: string;
	organizationId: string;
	organizationName: string;
	url: string;
	currentVersionNumber: number | null;
	lastFetchedAt: string | null;
	createdAt: string;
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
	citations: KnowledgeCitationRecord[];
};

export interface KnowledgeRepository {
	listSources(tenantId: string, organizationIds: string[] | null, limit: number, offset: number): Promise<{ items: KnowledgeSourceListItem[]; total: number }>;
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
	insertQuestion(question: KnowledgeQuestion, citations: KnowledgeAnswerCitation[]): Promise<void>;
	listQuestionsByUser(tenantId: string, userId: string, limit: number, offset: number): Promise<{ items: KnowledgeQuestionRecord[]; total: number }>;
}
