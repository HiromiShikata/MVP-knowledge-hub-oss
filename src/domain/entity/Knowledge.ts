export type KnowledgeSource = {
	id: string;
	tenantId: string;
	organizationId: string;
	url: string;
	currentVersionId: string | null;
	lastFetchedAt: string | null;
	createdAt: string;
};

export type KnowledgeDocumentVersion = {
	id: string;
	tenantId: string;
	sourceId: string;
	versionNumber: number;
	title: string;
	body: string;
	contentHash: string;
	fetchedAt: string;
};

export type KnowledgeQuestionStatus = "answered" | "no_evidence";

export type KnowledgeQuestion = {
	id: string;
	tenantId: string;
	userId: string;
	question: string;
	status: KnowledgeQuestionStatus;
	answer: string | null;
	createdAt: string;
};

export type KnowledgeAnswerCitation = {
	id: string;
	tenantId: string;
	questionId: string;
	citationNumber: number;
	versionId: string;
};
