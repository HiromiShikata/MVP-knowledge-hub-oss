import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { jsonRequest, login, responseJson } from "./api.testSupport";

const tenantPath = "/api/tenants/tenant-example";

describe("knowledge REST endpoints", () => {
	it("receives the Workers AI binding declared for the question route, without calling it", () => {
		expect(env.AI).toBeDefined();
	});

	it("requires a session", async () => {
		expect((await SELF.fetch(jsonRequest(`${tenantPath}/knowledge-sources`))).status).toBe(401);
		expect((await SELF.fetch(jsonRequest(`${tenantPath}/knowledge-questions`, "POST", { question: "返品" }))).status).toBe(401);
	});

	it("refuses an internal address and an unknown organization before anything is fetched", async () => {
		const owner = await login("owner@example.com", "ExampleOnlyPassword!2026");
		const cookie = owner.cookie as string;
		const internal = await SELF.fetch(
			jsonRequest(`${tenantPath}/knowledge-sources`, "POST", { organizationId: "missing", url: "http://localhost/admin" }, cookie),
		);
		expect(internal.status).toBe(400);
		expect(await responseJson<{ error: string; reason: string }>(internal)).toEqual({ error: "knowledge_url_rejected", reason: "internal_host" });
		const unknown = await SELF.fetch(
			jsonRequest(`${tenantPath}/knowledge-sources`, "POST", { organizationId: "missing", url: "https://example.com/kb" }, cookie),
		);
		expect(unknown.status).toBe(404);
		expect(await responseJson<{ error: string }>(unknown)).toEqual({ error: "not_found" });
	});

	it("lists sources and questions with limit and offset", async () => {
		const owner = await login("owner@example.com", "ExampleOnlyPassword!2026");
		const cookie = owner.cookie as string;
		const sources = await SELF.fetch(jsonRequest(`${tenantPath}/knowledge-sources?limit=1&offset=0`, "GET", undefined, cookie));
		expect(sources.status).toBe(200);
		const listedSources = await responseJson<{ items: unknown[]; total: number }>(sources);
		expect(listedSources.items).toHaveLength(Math.min(1, listedSources.total));
		const history = await SELF.fetch(jsonRequest(`${tenantPath}/knowledge-questions?limit=5&offset=0`, "GET", undefined, cookie));
		expect(history.status).toBe(200);
		const listedHistory = await responseJson<{ items: unknown[]; total: number }>(history);
		expect(listedHistory.items).toHaveLength(Math.min(5, listedHistory.total));
		expect((await SELF.fetch(jsonRequest(`${tenantPath}/knowledge-sources?limit=501`, "GET", undefined, cookie))).status).toBe(400);
	});

	it("rejects an empty question and answers a question with no evidence without calling a model", async () => {
		const owner = await login("owner@example.com", "ExampleOnlyPassword!2026");
		const cookie = owner.cookie as string;
		expect((await SELF.fetch(jsonRequest(`${tenantPath}/knowledge-questions`, "POST", { question: "   " }, cookie))).status).toBe(400);
		const unknown = `zqxv${crypto.randomUUID().replaceAll("-", "")}`;
		const asked = await SELF.fetch(jsonRequest(`${tenantPath}/knowledge-questions`, "POST", { question: unknown }, cookie));
		expect(asked.status).toBe(201);
		expect(await responseJson<{ status: string; answer: null; citations: unknown[] }>(asked)).toMatchObject({
			status: "no_evidence",
			answer: null,
			citations: [],
		});
	});
});
