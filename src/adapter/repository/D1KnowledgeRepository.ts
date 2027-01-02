import type {
	KnowledgeAnswerCitation,
	KnowledgeDocumentVersion,
	KnowledgeQuestion,
	KnowledgeQuestionStatus,
	KnowledgeSource,
} from "../../domain/entity/Knowledge";
import { escapeLikePattern } from "../../domain/policy/knowledgeSearch";
import type { QuestionQuotaPeriod } from "../../domain/policy/questionQuota";
import type {
	KnowledgeCitationRecord,
	KnowledgeQuestionRecord,
	KnowledgeRepository,
	KnowledgeSearchHit,
	KnowledgeSourceListItem,
	KnowledgeVersionListItem,
} from "../../domain/usecase/adapter-interface/KnowledgeRepository";

type SourceRow = {
	id: string;
	tenant_id: string;
	organization_id: string;
	url: string;
	current_version_id: string | null;
	last_fetched_at: string | null;
	created_at: string;
};

type VersionRow = {
	id: string;
	tenant_id: string;
	source_id: string;
	version_number: number;
	title: string;
	body: string;
	content_hash: string;
	fetched_at: string;
};

type QuestionRow = {
	id: string;
	tenant_id: string;
	user_id: string;
	question: string;
	status: KnowledgeQuestionStatus;
	answer: string | null;
	evidence_organization_ids: string | null;
	created_at: string;
};

type VersionListRow = {
	version_number: number;
	title: string;
	fetched_at: string;
	is_current: number;
};

const toSource = (row: SourceRow): KnowledgeSource => ({
	id: row.id,
	tenantId: row.tenant_id,
	organizationId: row.organization_id,
	url: row.url,
	currentVersionId: row.current_version_id,
	lastFetchedAt: row.last_fetched_at,
	createdAt: row.created_at,
});

const toVersion = (row: VersionRow): KnowledgeDocumentVersion => ({
	id: row.id,
	tenantId: row.tenant_id,
	sourceId: row.source_id,
	versionNumber: row.version_number,
	title: row.title,
	body: row.body,
	contentHash: row.content_hash,
	fetchedAt: row.fetched_at,
});

const organizationFilter = (column: string, organizationIds: string[] | null) =>
	organizationIds === null
		? { sql: "1=1", values: [] as (string | null)[] }
		: { sql: `${column} IN (SELECT value FROM json_each(?))`, values: [JSON.stringify(organizationIds)] };

const maximumLikeTerms = 10;

export class D1KnowledgeRepository implements KnowledgeRepository {
	constructor(private readonly database: D1Database) {}

	async listSources(tenantId: string, organizationIds: string[] | null, limit: number, offset: number) {
		const filter = organizationFilter("s.organization_id", organizationIds);
		const { results } = await this.database
			.prepare(
				`SELECT s.id, s.organization_id, o.name organization_name, s.url, s.last_fetched_at, s.created_at, v.version_number
				FROM knowledge_sources s
				LEFT JOIN organizations o ON o.id = s.organization_id
				LEFT JOIN knowledge_document_versions v ON v.id = s.current_version_id
				WHERE s.tenant_id = ? AND ${filter.sql}
				ORDER BY s.created_at, s.id LIMIT ? OFFSET ?`,
			)
			.bind(tenantId, ...filter.values, limit, offset)
			.all<{
				id: string;
				organization_id: string;
				organization_name: string | null;
				url: string;
				last_fetched_at: string | null;
				created_at: string;
				version_number: number | null;
			}>();
		const count = await this.database
			.prepare(`SELECT count(*) total FROM knowledge_sources s WHERE s.tenant_id = ? AND ${filter.sql}`)
			.bind(tenantId, ...filter.values)
			.first<{ total: number }>();
		const items: KnowledgeSourceListItem[] = results.map((row) => ({
			id: row.id,
			organizationId: row.organization_id,
			organizationName: row.organization_name ?? "",
			url: row.url,
			currentVersionNumber: row.version_number,
			lastFetchedAt: row.last_fetched_at,
			createdAt: row.created_at,
		}));
		return { items, total: count?.total ?? 0 };
	}

	async findSourceDetail(tenantId: string, sourceId: string) {
		const row = await this.database
			.prepare(
				`SELECT s.id, s.organization_id, o.name organization_name, s.url, s.last_fetched_at, s.created_at, v.version_number
				FROM knowledge_sources s
				LEFT JOIN organizations o ON o.id = s.organization_id AND o.tenant_id = s.tenant_id
				LEFT JOIN knowledge_document_versions v ON v.id = s.current_version_id AND v.tenant_id = s.tenant_id
				WHERE s.tenant_id = ? AND s.id = ?`,
			)
			.bind(tenantId, sourceId)
			.first<{
				id: string;
				organization_id: string;
				organization_name: string | null;
				url: string;
				last_fetched_at: string | null;
				created_at: string;
				version_number: number | null;
			}>();
		if (!row) return null;
		return {
			id: row.id,
			organizationId: row.organization_id,
			organizationName: row.organization_name ?? "",
			url: row.url,
			currentVersionNumber: row.version_number,
			lastFetchedAt: row.last_fetched_at,
			createdAt: row.created_at,
		};
	}

	async listVersions(tenantId: string, sourceId: string, limit: number, offset: number) {
		const { results } = await this.database
			.prepare(
				`SELECT v.version_number, v.title, v.fetched_at, CASE WHEN v.id = s.current_version_id THEN 1 ELSE 0 END is_current
				FROM knowledge_document_versions v
				JOIN knowledge_sources s ON s.id = v.source_id AND s.tenant_id = v.tenant_id
				WHERE s.tenant_id = ? AND s.id = ?
				ORDER BY v.version_number ASC LIMIT ? OFFSET ?`,
			)
			.bind(tenantId, sourceId, limit, offset)
			.all<VersionListRow>();
		const count = await this.database
			.prepare(
				`SELECT count(*) total
				FROM knowledge_document_versions v
				JOIN knowledge_sources s ON s.id = v.source_id AND s.tenant_id = v.tenant_id
				WHERE s.tenant_id = ? AND s.id = ?`,
			)
			.bind(tenantId, sourceId)
			.first<{ total: number }>();
		const items: KnowledgeVersionListItem[] = results.map((row) => ({
			versionNumber: row.version_number,
			title: row.title,
			fetchedAt: row.fetched_at,
			isCurrent: row.is_current === 1,
		}));
		return { items, total: count?.total ?? 0 };
	}

	async findSource(tenantId: string, sourceId: string) {
		const row = await this.database.prepare("SELECT * FROM knowledge_sources WHERE tenant_id = ? AND id = ?").bind(tenantId, sourceId).first<SourceRow>();
		return row ? toSource(row) : null;
	}

	async findSourceByOrganizationAndUrl(tenantId: string, organizationId: string, url: string) {
		const row = await this.database
			.prepare("SELECT * FROM knowledge_sources WHERE tenant_id = ? AND organization_id = ? AND url = ?")
			.bind(tenantId, organizationId, url)
			.first<SourceRow>();
		return row ? toSource(row) : null;
	}

	async findCurrentVersion(sourceId: string) {
		const row = await this.database
			.prepare("SELECT v.* FROM knowledge_sources s JOIN knowledge_document_versions v ON v.id = s.current_version_id WHERE s.id = ?")
			.bind(sourceId)
			.first<VersionRow>();
		return row ? toVersion(row) : null;
	}

	async createSource(source: KnowledgeSource, version: KnowledgeDocumentVersion) {
		await this.database.batch([
			this.database
				.prepare("INSERT INTO knowledge_sources (id,tenant_id,organization_id,url,current_version_id,last_fetched_at,created_at) VALUES (?,?,?,?,?,?,?)")
				.bind(source.id, source.tenantId, source.organizationId, source.url, source.currentVersionId, source.lastFetchedAt, source.createdAt),
			...this.versionStatements(version),
		]);
	}

	async appendVersion(source: KnowledgeSource, version: KnowledgeDocumentVersion) {
		await this.database.batch([
			...this.versionStatements(version),
			this.database
				.prepare("UPDATE knowledge_sources SET current_version_id = ?, last_fetched_at = ? WHERE id = ?")
				.bind(source.currentVersionId, source.lastFetchedAt, source.id),
		]);
	}

	async touchFetched(sourceId: string, fetchedAt: string) {
		await this.database.prepare("UPDATE knowledge_sources SET last_fetched_at = ? WHERE id = ?").bind(fetchedAt, sourceId).run();
	}

	async searchCurrentVersions(input: { tenantId: string; organizationIds: string[] | null; matchQuery: string | null; likeTerms: string[]; limit: number }) {
		const filter = organizationFilter("s.organization_id", input.organizationIds);
		const hits = new Map<string, KnowledgeSearchHit>();
		if (input.matchQuery !== null) {
			const { results } = await this.database
				.prepare(
					`SELECT v.id version_id, s.id source_id, s.organization_id, s.url, v.version_number, v.title, v.body
					FROM knowledge_document_search
					JOIN knowledge_document_versions v ON v.id = knowledge_document_search.version_id
					JOIN knowledge_sources s ON s.current_version_id = v.id
					WHERE knowledge_document_search MATCH ? AND s.tenant_id = ? AND ${filter.sql}
					ORDER BY bm25(knowledge_document_search) LIMIT ?`,
				)
				.bind(input.matchQuery, input.tenantId, ...filter.values, input.limit)
				.all<SearchRow>();
			for (const row of results) hits.set(row.version_id, toHit(row));
		}
		const likeTerms = input.likeTerms.slice(0, maximumLikeTerms);
		if (likeTerms.length > 0) {
			const patterns = likeTerms.flatMap((term) => [escapeLikePattern(term), escapeLikePattern(term)]);
			const condition = likeTerms.map(() => "(v.title LIKE ? ESCAPE '\\' OR v.body LIKE ? ESCAPE '\\')").join(" OR ");
			const { results } = await this.database
				.prepare(
					`SELECT v.id version_id, s.id source_id, s.organization_id, s.url, v.version_number, v.title, v.body
					FROM knowledge_document_versions v
					JOIN knowledge_sources s ON s.current_version_id = v.id
					WHERE s.tenant_id = ? AND ${filter.sql} AND (${condition})
					LIMIT ?`,
				)
				.bind(input.tenantId, ...filter.values, ...patterns, input.limit)
				.all<SearchRow>();
			for (const row of results) if (!hits.has(row.version_id)) hits.set(row.version_id, toHit(row));
		}
		return [...hits.values()];
	}

	async insertQuestion(question: KnowledgeQuestion, citations: KnowledgeAnswerCitation[], evidenceOrganizationIds: string[]) {
		await this.database.batch([
			this.database
				.prepare("INSERT INTO knowledge_questions (id,tenant_id,user_id,question,status,answer,evidence_organization_ids,created_at) VALUES (?,?,?,?,?,?,?,?)")
				.bind(
					question.id,
					question.tenantId,
					question.userId,
					question.question,
					question.status,
					question.answer,
					JSON.stringify(evidenceOrganizationIds),
					question.createdAt,
				),
			...citations.map((citation) =>
				this.database
					.prepare("INSERT INTO knowledge_answer_citations (id,tenant_id,question_id,citation_number,version_id) VALUES (?,?,?,?,?)")
					.bind(citation.id, citation.tenantId, citation.questionId, citation.citationNumber, citation.versionId),
			),
		]);
	}

	async listQuestionsByUser(tenantId: string, userId: string, limit: number, offset: number) {
		const { results } = await this.database
			.prepare("SELECT * FROM knowledge_questions WHERE tenant_id = ? AND user_id = ? ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?")
			.bind(tenantId, userId, limit, offset)
			.all<QuestionRow>();
		const count = await this.database
			.prepare("SELECT count(*) total FROM knowledge_questions WHERE tenant_id = ? AND user_id = ?")
			.bind(tenantId, userId)
			.first<{ total: number }>();
		const questionIds = JSON.stringify(results.map((row) => row.id));
		const citationRows =
			results.length === 0
				? { results: [] as CitationRow[] }
				: await this.database
						.prepare(
							`SELECT c.question_id, c.citation_number, v.id version_id, v.version_number, v.title, s.id source_id, s.organization_id, s.url
							FROM knowledge_answer_citations c
							JOIN knowledge_document_versions v ON v.id = c.version_id
							JOIN knowledge_sources s ON s.id = v.source_id
							WHERE c.tenant_id = ? AND c.question_id IN (SELECT value FROM json_each(?))
							ORDER BY c.citation_number`,
						)
						.bind(tenantId, questionIds)
						.all<CitationRow>();
		const items: KnowledgeQuestionRecord[] = results.map((row) => ({
			question: {
				id: row.id,
				tenantId: row.tenant_id,
				userId: row.user_id,
				question: row.question,
				status: row.status,
				answer: row.answer,
				createdAt: row.created_at,
			},
			evidenceOrganizationIds: row.evidence_organization_ids === null ? null : (JSON.parse(row.evidence_organization_ids) as string[]),
			citations: citationRows.results
				.filter((citation) => citation.question_id === row.id)
				.map(
					(citation): KnowledgeCitationRecord => ({
						citationNumber: citation.citation_number,
						versionId: citation.version_id,
						versionNumber: citation.version_number,
						title: citation.title,
						sourceId: citation.source_id,
						organizationId: citation.organization_id,
						url: citation.url,
					}),
				),
		}));
		return { items, total: count?.total ?? 0 };
	}

	async reserveQuestionQuota(entry: { id: string; tenantId: string; countedAt: string }, period: QuestionQuotaPeriod, limit: number) {
		const result = await this.database
			.prepare(
				`INSERT INTO question_quota_entries (id, tenant_id, counted_at) SELECT ?, ?, ? WHERE (SELECT COUNT(*) FROM question_quota_entries WHERE tenant_id = ? AND counted_at >= ? AND counted_at < ?) < ?`,
			)
			.bind(entry.id, entry.tenantId, entry.countedAt, entry.tenantId, period.startsAt, period.endsAt, limit)
			.run();
		return result.meta.changes === 1;
	}

	async releaseQuestionQuota(id: string) {
		await this.database.prepare("DELETE FROM question_quota_entries WHERE id = ?").bind(id).run();
	}

	async countQuestionQuota(tenantId: string, period: QuestionQuotaPeriod) {
		const row = await this.database
			.prepare("SELECT COUNT(*) total FROM question_quota_entries WHERE tenant_id = ? AND counted_at >= ? AND counted_at < ?")
			.bind(tenantId, period.startsAt, period.endsAt)
			.first<{ total: number }>();
		return row?.total ?? 0;
	}

	private versionStatements(version: KnowledgeDocumentVersion) {
		return [
			this.database
				.prepare("INSERT INTO knowledge_document_versions (id,tenant_id,source_id,version_number,title,body,content_hash,fetched_at) VALUES (?,?,?,?,?,?,?,?)")
				.bind(version.id, version.tenantId, version.sourceId, version.versionNumber, version.title, version.body, version.contentHash, version.fetchedAt),
			this.database.prepare("INSERT INTO knowledge_document_search (version_id,title,body) VALUES (?,?,?)").bind(version.id, version.title, version.body),
		];
	}
}

type SearchRow = {
	version_id: string;
	source_id: string;
	organization_id: string;
	url: string;
	version_number: number;
	title: string;
	body: string;
};

type CitationRow = {
	question_id: string;
	citation_number: number;
	version_id: string;
	version_number: number;
	title: string;
	source_id: string;
	organization_id: string;
	url: string;
};

const toHit = (row: SearchRow): KnowledgeSearchHit => ({
	versionId: row.version_id,
	sourceId: row.source_id,
	organizationId: row.organization_id,
	url: row.url,
	versionNumber: row.version_number,
	title: row.title,
	body: row.body,
});
