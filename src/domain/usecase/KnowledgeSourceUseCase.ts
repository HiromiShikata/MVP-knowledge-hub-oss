import type { Actor } from "../entity/Actor";
import type { KnowledgeDocumentVersion, KnowledgeSource } from "../entity/Knowledge";
import type { Tenant } from "../entity/Tenant";
import { contentHashOf, maximumDocumentCharacters, normalizeDocumentText } from "../policy/knowledgeDocument";
import { checkFetchableUrl } from "../policy/webPageUrlPolicy";
import { isUnrestricted, isWithinScope, recordAuditLog, requirePermission } from "./accessControl";
import type { Clock } from "./adapter-interface/Clock";
import type { KnowledgeSourceListItem, KnowledgeVersionListItem } from "./adapter-interface/KnowledgeRepository";
import type { Repositories } from "./adapter-interface/Repositories";
import type { FetchedPage, WebPageFetcher } from "./adapter-interface/WebPageFetcher";
import type { CurrentUser } from "./CurrentUser";
import { DomainError } from "./DomainError";
import type { Input } from "./input";

export const visibleOrganizationIds = (actor: Actor): string[] | null => (isUnrestricted(actor) ? null : [...actor.viewableOrganizationIds]);

export type KnowledgeSourceResponse = {
	id: string;
	organizationId: string;
	url: string;
	currentVersionNumber: number | null;
	lastFetchedAt: string | null;
	createdAt: string;
};

export type KnowledgeRefreshResponse = KnowledgeSourceResponse & { changed: boolean };

const toResponse = (source: KnowledgeSource, version: KnowledgeDocumentVersion | null): KnowledgeSourceResponse => ({
	id: source.id,
	organizationId: source.organizationId,
	url: source.url,
	currentVersionNumber: version?.versionNumber ?? null,
	lastFetchedAt: source.lastFetchedAt,
	createdAt: source.createdAt,
});

const prepareDocument = async (page: FetchedPage) => {
	const title = normalizeDocumentText(page.title).slice(0, 300);
	const body = normalizeDocumentText(page.body).slice(0, maximumDocumentCharacters);
	return { title, body, contentHash: await contentHashOf(title, body) };
};

export class KnowledgeSourceUseCase {
	constructor(
		private readonly repositories: Repositories,
		private readonly clock: Clock,
		private readonly fetcher: WebPageFetcher,
	) {}

	async list(current: CurrentUser, tenant: Tenant, limit: number, offset: number): Promise<{ items: KnowledgeSourceListItem[]; total: number }> {
		requirePermission(current, tenant, "knowledge.read", "knowledgeSource.manage");
		return this.repositories.knowledge.listSources(tenant.id, visibleOrganizationIds(current.actor), limit, offset);
	}

	async detail(current: CurrentUser, tenant: Tenant, sourceId: string): Promise<KnowledgeSourceListItem> {
		requirePermission(current, tenant, "knowledge.read", "knowledgeSource.manage");
		const source = await this.repositories.knowledge.findSourceDetail(tenant.id, sourceId);
		if (!source || !isWithinScope(current.actor, tenant.id, [source.organizationId])) throw new DomainError("not_found");
		return source;
	}

	async listVersions(
		current: CurrentUser,
		tenant: Tenant,
		sourceId: string,
		limit: number,
		offset: number,
	): Promise<{ items: KnowledgeVersionListItem[]; total: number }> {
		requirePermission(current, tenant, "knowledge.read", "knowledgeSource.manage");
		const source = await this.repositories.knowledge.findSourceDetail(tenant.id, sourceId);
		if (!source || !isWithinScope(current.actor, tenant.id, [source.organizationId])) throw new DomainError("not_found");
		return this.repositories.knowledge.listVersions(tenant.id, sourceId, limit, offset);
	}

	async create(current: CurrentUser, tenant: Tenant, input: Input): Promise<KnowledgeSourceResponse> {
		requirePermission(current, tenant, "knowledgeSource.manage");
		const checked = checkFetchableUrl(input.url);
		if (!checked.ok) throw new DomainError("knowledge_url_rejected", [], { reason: checked.reason });
		const url = checked.url.href;
		const organizationId = typeof input.organizationId === "string" ? input.organizationId : "";
		const organization = (await this.repositories.organizations.listByTenant(tenant.id)).find((candidate) => candidate.id === organizationId);
		if (!organization || !isWithinScope(current.actor, tenant.id, [organization.id])) throw new DomainError("not_found");
		if (await this.repositories.knowledge.findSourceByOrganizationAndUrl(tenant.id, organization.id, url)) throw new DomainError("source_taken");
		const prepared = await prepareDocument(await this.fetcher.fetch(url));
		const now = this.clock.now().toISOString();
		const sourceId = crypto.randomUUID();
		const version: KnowledgeDocumentVersion = {
			id: crypto.randomUUID(),
			tenantId: tenant.id,
			sourceId,
			versionNumber: 1,
			title: prepared.title,
			body: prepared.body,
			contentHash: prepared.contentHash,
			fetchedAt: now,
		};
		const source: KnowledgeSource = {
			id: sourceId,
			tenantId: tenant.id,
			organizationId: organization.id,
			url,
			currentVersionId: version.id,
			lastFetchedAt: now,
			createdAt: now,
		};
		await this.repositories.knowledge.createSource(source, version);
		await recordAuditLog(
			this.repositories.auditLogs,
			{
				tenantId: tenant.id,
				actorUserId: current.user.id,
				action: "knowledgeSource.created",
				targetType: "knowledge_source",
				targetId: source.id,
				targetLabel: organization.name,
			},
			this.clock,
		);
		return toResponse(source, version);
	}

	async refresh(current: CurrentUser, tenant: Tenant, sourceId: string): Promise<KnowledgeRefreshResponse> {
		requirePermission(current, tenant, "knowledgeSource.manage");
		const source = await this.repositories.knowledge.findSource(tenant.id, sourceId);
		if (!source || !isWithinScope(current.actor, tenant.id, [source.organizationId])) throw new DomainError("not_found");
		const prepared = await prepareDocument(await this.fetcher.fetch(source.url));
		const now = this.clock.now().toISOString();
		const latest = await this.repositories.knowledge.findCurrentVersion(source.id);
		if (latest && latest.contentHash === prepared.contentHash) {
			await this.repositories.knowledge.touchFetched(source.id, now);
			return { ...toResponse({ ...source, lastFetchedAt: now }, latest), changed: false };
		}
		const versionNumber = (latest?.versionNumber ?? 0) + 1;
		const version: KnowledgeDocumentVersion = {
			id: crypto.randomUUID(),
			tenantId: tenant.id,
			sourceId: source.id,
			versionNumber,
			title: prepared.title,
			body: prepared.body,
			contentHash: prepared.contentHash,
			fetchedAt: now,
		};
		const next: KnowledgeSource = { ...source, currentVersionId: version.id, lastFetchedAt: now };
		await this.repositories.knowledge.appendVersion(next, version);
		await recordAuditLog(
			this.repositories.auditLogs,
			{
				tenantId: tenant.id,
				actorUserId: current.user.id,
				action: "knowledgeSource.refreshed",
				targetType: "knowledge_source",
				targetId: source.id,
				targetLabel: `version ${versionNumber}`,
			},
			this.clock,
		);
		return { ...toResponse(next, version), changed: true };
	}
}
