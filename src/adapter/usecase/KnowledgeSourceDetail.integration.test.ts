import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import type { Actor } from "../../domain/entity/Actor";
import type { PermissionCode } from "../../domain/entity/Permission";
import type { Tenant } from "../../domain/entity/Tenant";
import type { Clock } from "../../domain/usecase/adapter-interface/Clock";
import type { FetchedPage, WebPageFetcher } from "../../domain/usecase/adapter-interface/WebPageFetcher";
import type { CurrentUser } from "../../domain/usecase/CurrentUser";
import { DomainError } from "../../domain/usecase/DomainError";
import { KnowledgeSourceUseCase } from "../../domain/usecase/KnowledgeSourceUseCase";
import { SessionUseCase } from "../../domain/usecase/SessionUseCase";
import { createD1Repositories } from "../repository/createD1Repositories";

const clock: Clock = { now: () => new Date("2026-12-28T00:00:00.000Z") };
const repositories = createD1Repositories(env.DB);

class FakeFetcher implements WebPageFetcher {
	pages = new Map<string, FetchedPage>();

	async fetch(url: string): Promise<FetchedPage> {
		const page = this.pages.get(url);
		if (!page) throw new DomainError("knowledge_fetch_failed", [], { reason: "status", status: 404 });
		return page;
	}
}

const loadTenant = async (): Promise<Tenant> => {
	const tenant = await repositories.tenants.findByIdOrSlug("tenant-example");
	if (!tenant) throw new Error("seeded tenant missing");
	return tenant;
};

const ownerOf = async (): Promise<CurrentUser> => {
	const current = await new SessionUseCase(repositories, clock).currentUserOf("owner-user");
	if (!current) throw new Error("seeded owner missing");
	return current;
};

const memberOf = (
	tenant: Tenant,
	viewableOrganizationIds: string[],
	permissions: PermissionCode[] = ["knowledge.read", "knowledgeSource.manage"],
): CurrentUser => {
	const actor: Actor = {
		userId: "member-knowledge",
		tenantId: tenant.id,
		isSuperAdmin: false,
		viewableOrganizationIds,
		roles: [{ id: "member-role", isOwner: false, permissions }],
	};
	return {
		user: {
			id: "member-knowledge",
			tenantId: tenant.id,
			name: "Example Reader",
			email: "reader@example.com",
			passwordHash: null,
			isSuperAdmin: false,
			status: "active",
			consentedAt: null,
			createdAt: "2026-12-26T00:00:00.000Z",
		},
		actor,
		tenant,
	};
};

const createOrganization = async (tenant: Tenant, name: string) => {
	const id = crypto.randomUUID();
	await repositories.organizations.save([{ id, tenantId: tenant.id, name, parentOrganizationId: null, createdAt: "2026-12-26T00:00:00.000Z" }]);
	return id;
};

const createSource = async (tenant: Tenant, owner: CurrentUser, fetcher: FakeFetcher, body = "Example body", organizationId = "") => {
	const sourceOrganizationId = organizationId || (await createOrganization(tenant, `Example Organization ${crypto.randomUUID()}`));
	const url = `https://example.com/kb/${crypto.randomUUID()}`;
	fetcher.pages.set(url, { title: "Example title", body });
	const source = await new KnowledgeSourceUseCase(repositories, clock, fetcher).create(owner, tenant, { organizationId: sourceOrganizationId, url });
	return { organizationId: sourceOrganizationId, source, url };
};

const errorCodeOf = async (action: () => Promise<unknown>) => {
	try {
		await action();
	} catch (error) {
		if (error instanceof DomainError) return error.code;
		throw error;
	}
	throw new Error("expected a DomainError");
};

describe("knowledge source detail use case", () => {
	it("returns source fields with the organization name and current version without document content", async () => {
		const tenant = await loadTenant();
		const owner = await ownerOf();
		const fetcher = new FakeFetcher();
		const { organizationId, source, url } = await createSource(tenant, owner, fetcher);

		const detail = await new KnowledgeSourceUseCase(repositories, clock, fetcher).detail(owner, tenant, source.id);

		expect(detail).toEqual({
			id: source.id,
			organizationId,
			organizationName: expect.stringMatching(/^Example Organization /),
			url,
			currentVersionNumber: 1,
			lastFetchedAt: source.lastFetchedAt,
			createdAt: source.createdAt,
		});
		expect(detail).not.toHaveProperty("body");
		expect(detail).not.toHaveProperty("contentHash");
	});

	it("reports the newer current version after a refresh", async () => {
		const tenant = await loadTenant();
		const owner = await ownerOf();
		const fetcher = new FakeFetcher();
		const { source, url } = await createSource(tenant, owner, fetcher);
		fetcher.pages.set(url, { title: "Example title", body: "Example refreshed body" });
		await new KnowledgeSourceUseCase(repositories, clock, fetcher).refresh(owner, tenant, source.id);

		const detail = await new KnowledgeSourceUseCase(repositories, clock, fetcher).detail(owner, tenant, source.id);

		expect(detail.currentVersionNumber).toBe(2);
	});

	it.each([
		["unknown id", crypto.randomUUID()],
		["source from another tenant", "other-tenant-source"],
		["source in an organization outside the reader view", "hidden-source"],
	])("reports not_found for %s", async (_caseName, sourceId) => {
		const tenant = await loadTenant();
		const owner = await ownerOf();
		const fetcher = new FakeFetcher();
		let reader: CurrentUser;
		let id = sourceId;
		if (sourceId === "other-tenant-source") {
			const otherTenant: Tenant = { ...tenant, id: crypto.randomUUID(), slug: `other-${crypto.randomUUID()}` };
			await env.DB.prepare("INSERT INTO tenants (id,slug,name,website_url,status,notification_email,created_at) VALUES (?,?,?,?,?,?,?)")
				.bind(otherTenant.id, otherTenant.slug, "Example Other Tenant", null, "active", null, otherTenant.createdAt)
				.run();
			const otherOrganizationId = await createOrganization(otherTenant, "Example Other Organization");
			const other = await createSource(otherTenant, memberOf(otherTenant, [otherOrganizationId]), fetcher, "Example body", otherOrganizationId);
			id = other.source.id;
			reader = owner;
		} else if (sourceId === "hidden-source") {
			const created = await createSource(tenant, owner, fetcher);
			id = created.source.id;
			reader = memberOf(tenant, []);
		} else {
			reader = owner;
		}

		expect(await errorCodeOf(() => new KnowledgeSourceUseCase(repositories, clock, fetcher).detail(reader, tenant, id))).toBe("not_found");
	});

	it("reports forbidden when the reader has neither knowledge permission", async () => {
		const tenant = await loadTenant();
		const owner = await ownerOf();
		const fetcher = new FakeFetcher();
		const { organizationId, source } = await createSource(tenant, owner, fetcher);

		expect(
			await errorCodeOf(() => new KnowledgeSourceUseCase(repositories, clock, fetcher).detail(memberOf(tenant, [organizationId], []), tenant, source.id)),
		).toBe("forbidden");
	});

	it("lists versions in ascending order, marks only the current version, and applies paging", async () => {
		const tenant = await loadTenant();
		const owner = await ownerOf();
		const fetcher = new FakeFetcher();
		const { source, url } = await createSource(tenant, owner, fetcher);
		const useCase = new KnowledgeSourceUseCase(repositories, clock, fetcher);
		for (const [title, body] of [
			["Example second title", "Example second body"],
			["Example third title", "Example third body"],
		]) {
			fetcher.pages.set(url, { title, body });
			await useCase.refresh(owner, tenant, source.id);
		}

		const result = await useCase.listVersions(owner, tenant, source.id, 1, 1);

		expect(result).toEqual({ items: [{ versionNumber: 2, title: "Example second title", fetchedAt: expect.any(String), isCurrent: false }], total: 3 });
		const all = await useCase.listVersions(owner, tenant, source.id, 100, 0);
		expect(all.items.map((item) => item.versionNumber)).toEqual([1, 2, 3]);
		expect(all.items.filter((item) => item.isCurrent).map((item) => item.versionNumber)).toEqual([3]);
	});

	it("applies the same not_found and forbidden rules to version lists", async () => {
		const tenant = await loadTenant();
		const owner = await ownerOf();
		const fetcher = new FakeFetcher();
		const { organizationId, source } = await createSource(tenant, owner, fetcher);
		const useCase = new KnowledgeSourceUseCase(repositories, clock, fetcher);

		expect(await errorCodeOf(() => useCase.listVersions(owner, tenant, crypto.randomUUID(), 100, 0))).toBe("not_found");
		expect(await errorCodeOf(() => useCase.listVersions(memberOf(tenant, [organizationId], []), tenant, source.id, 100, 0))).toBe("forbidden");
		expect(await errorCodeOf(() => useCase.listVersions(memberOf(tenant, [], ["knowledge.read"]), tenant, source.id, 100, 0))).toBe("not_found");
	});

	it("does not include document body or content hash in version items", async () => {
		const tenant = await loadTenant();
		const owner = await ownerOf();
		const fetcher = new FakeFetcher();
		const { source } = await createSource(tenant, owner, fetcher);

		const result = await new KnowledgeSourceUseCase(repositories, clock, fetcher).listVersions(owner, tenant, source.id, 100, 0);

		expect(result.items[0]).not.toHaveProperty("body");
		expect(result.items[0]).not.toHaveProperty("contentHash");
	});
});
