import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import type { Clock } from "../../../domain/usecase/adapter-interface/Clock";
import type { FetchedPage, WebPageFetcher } from "../../../domain/usecase/adapter-interface/WebPageFetcher";
import { DomainError } from "../../../domain/usecase/DomainError";
import { KnowledgeSourceUseCase } from "../../../domain/usecase/KnowledgeSourceUseCase";
import { SessionUseCase } from "../../../domain/usecase/SessionUseCase";
import { createD1Repositories } from "../../repository/createD1Repositories";
import { jsonRequest, login, responseJson } from "./api.testSupport";

const tenantPath = "/api/tenants/tenant-example";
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

const createRestSource = async () => {
	const organizationId = crypto.randomUUID();
	const url = `https://example.com/kb/${crypto.randomUUID()}`;
	await repositories.organizations.save([
		{
			id: organizationId,
			tenantId: "tenant-example",
			name: `Example Organization ${crypto.randomUUID()}`,
			parentOrganizationId: null,
			createdAt: "2026-12-26T00:00:00.000Z",
		},
	]);
	const fetcher = new FakeFetcher();
	fetcher.pages.set(url, { title: "Example title", body: "Example body" });
	const tenant = await repositories.tenants.findByIdOrSlug("tenant-example");
	if (!tenant) throw new Error("seeded tenant missing");
	const current = await new SessionUseCase(repositories, clock).currentUserOf("owner-user");
	if (!current) throw new Error("seeded owner missing");
	const source = await new KnowledgeSourceUseCase(repositories, clock, fetcher).create(current, tenant, { organizationId, url });
	return { id: source.id, url };
};

describe("knowledge source detail REST endpoints", () => {
	it("requires a session for detail and returns the exact detail keys for the owner", async () => {
		const owner = await login("owner@example.com", "ExampleOnlyPassword!2026");
		const cookie = owner.cookie as string;
		const source = await createRestSource();

		expect((await SELF.fetch(jsonRequest(`${tenantPath}/knowledge-sources/${source.id}`))).status).toBe(401);
		const response = await SELF.fetch(jsonRequest(`${tenantPath}/knowledge-sources/${source.id}`, "GET", undefined, cookie));
		expect(response.status).toBe(200);
		const body = await responseJson<Record<string, unknown>>(response);
		expect(Object.keys(body).sort()).toEqual(["createdAt", "currentVersionNumber", "id", "lastFetchedAt", "organizationId", "organizationName", "url"]);
		expect(body).toMatchObject({ id: source.id, url: source.url, organizationName: expect.stringMatching(/^Example Organization /), currentVersionNumber: 1 });
		expect(body).not.toHaveProperty("body");
		expect(body).not.toHaveProperty("contentHash");
	});

	it("returns not_found for an unknown detail id", async () => {
		const owner = await login("owner@example.com", "ExampleOnlyPassword!2026");
		const response = await SELF.fetch(jsonRequest(`${tenantPath}/knowledge-sources/${crypto.randomUUID()}`, "GET", undefined, owner.cookie as string));

		expect(response.status).toBe(404);
		expect(await responseJson<{ error: string }>(response)).toEqual({ error: "not_found" });
	});

	it("requires a session, validates version pagination, and returns the real total", async () => {
		const owner = await login("owner@example.com", "ExampleOnlyPassword!2026");
		const cookie = owner.cookie as string;
		const source = await createRestSource();

		expect((await SELF.fetch(jsonRequest(`${tenantPath}/knowledge-sources/${source.id}/versions`))).status).toBe(401);
		const invalid = await SELF.fetch(jsonRequest(`${tenantPath}/knowledge-sources/${source.id}/versions?limit=501`, "GET", undefined, cookie));
		expect(invalid.status).toBe(400);
		expect(await responseJson<{ error: string }>(invalid)).toEqual({ error: "invalid_input" });

		const response = await SELF.fetch(jsonRequest(`${tenantPath}/knowledge-sources/${source.id}/versions?limit=1&offset=0`, "GET", undefined, cookie));
		expect(response.status).toBe(200);
		const body = await responseJson<{ items: Array<Record<string, unknown>>; total: number }>(response);
		expect(body.items).toHaveLength(1);
		expect(body.total).toBe(1);
		expect(Object.keys(body.items[0]).sort()).toEqual(["fetchedAt", "isCurrent", "title", "versionNumber"]);
	});
});
