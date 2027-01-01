import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import type { Actor } from "../../domain/entity/Actor";
import type { Tenant } from "../../domain/entity/Tenant";
import type { Clock } from "../../domain/usecase/adapter-interface/Clock";
import type { FetchedPage, WebPageFetcher } from "../../domain/usecase/adapter-interface/WebPageFetcher";
import type { CurrentUser } from "../../domain/usecase/CurrentUser";
import { DomainError } from "../../domain/usecase/DomainError";
import { KnowledgeQuestionUseCase } from "../../domain/usecase/KnowledgeQuestionUseCase";
import { KnowledgeSourceUseCase } from "../../domain/usecase/KnowledgeSourceUseCase";
import { SessionUseCase } from "../../domain/usecase/SessionUseCase";
import { InMemoryAnswerGenerator } from "../answer/InMemoryAnswerGenerator";
import { createD1Repositories } from "../repository/createD1Repositories";
import { D1BillingRepository } from "../repository/D1BillingRepository";

const clock: Clock = { now: () => new Date("2026-12-28T00:00:00.000Z") };
const repositories = createD1Repositories(env.DB);

class FakeFetcher implements WebPageFetcher {
	readonly requested: string[] = [];
	pages = new Map<string, FetchedPage>();
	async fetch(url: string): Promise<FetchedPage> {
		this.requested.push(url);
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

const memberOf = (tenant: Tenant, viewableOrganizationIds: string[]): CurrentUser => {
	const actor: Actor = {
		userId: "member-knowledge",
		tenantId: tenant.id,
		isSuperAdmin: false,
		viewableOrganizationIds,
		roles: [{ id: "member-role", isOwner: false, permissions: ["knowledge.read", "knowledgeSource.manage"] }],
	};
	return {
		user: {
			id: "member-knowledge",
			tenantId: tenant.id,
			name: "閲覧者",
			email: "member-knowledge@example.com",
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

const errorCodeOf = async (action: () => Promise<unknown>) => {
	try {
		await action();
	} catch (error) {
		if (error instanceof DomainError) return { code: error.code, values: error.values };
		throw error;
	}
	throw new Error("expected a DomainError");
};

const versionCountOf = async (sourceId: string) =>
	(await env.DB.prepare("SELECT count(*) total FROM knowledge_document_versions WHERE source_id = ?").bind(sourceId).first<{ total: number }>())?.total;

describe("knowledge source use case", () => {
	it("keeps one version per distinct content and creates a new version only when the content changes", async () => {
		const tenant = await loadTenant();
		const owner = await ownerOf();
		const organizationId = await createOrganization(tenant, `返品-${crypto.randomUUID()}`);
		const fetcher = new FakeFetcher();
		const sources = new KnowledgeSourceUseCase(repositories, clock, fetcher);
		const url = `https://example.com/kb/${crypto.randomUUID()}`;
		fetcher.pages.set(url, { title: "返品", body: "返品の期限は30日以内です。" });

		const created = await sources.create(owner, tenant, { organizationId, url });
		expect(created).toMatchObject({ organizationId, url, currentVersionNumber: 1 });
		expect(await versionCountOf(created.id)).toBe(1);

		const unchanged = await sources.refresh(owner, tenant, created.id);
		expect(unchanged).toMatchObject({ changed: false, currentVersionNumber: 1 });
		expect(await versionCountOf(created.id)).toBe(1);

		fetcher.pages.set(url, { title: "返品", body: "返品の期限は60日以内です。" });
		const changed = await sources.refresh(owner, tenant, created.id);
		expect(changed).toMatchObject({ changed: true, currentVersionNumber: 2 });
		expect(await versionCountOf(created.id)).toBe(2);
		const audit = await env.DB.prepare("SELECT action FROM audit_logs WHERE target_id = ? ORDER BY created_at, rowid")
			.bind(created.id)
			.all<{ action: string }>();
		expect(audit.results.map((row) => row.action)).toEqual(["knowledgeSource.created", "knowledgeSource.refreshed"]);
	});

	it("refuses an internal address before it requests anything, and reports an organization the reader cannot view as not found", async () => {
		const tenant = await loadTenant();
		const owner = await ownerOf();
		const hidden = await createOrganization(tenant, `社外秘-${crypto.randomUUID()}`);
		const fetcher = new FakeFetcher();
		const sources = new KnowledgeSourceUseCase(repositories, clock, fetcher);

		expect(await errorCodeOf(() => sources.create(owner, tenant, { organizationId: hidden, url: "http://192.168.0.10/" }))).toEqual({
			code: "knowledge_url_rejected",
			values: { reason: "address" },
		});
		expect(await errorCodeOf(() => sources.create(owner, tenant, { organizationId: hidden, url: "https://wiki.internal/a" }))).toEqual({
			code: "knowledge_url_rejected",
			values: { reason: "internal_host" },
		});
		expect(fetcher.requested).toEqual([]);

		const reader = memberOf(tenant, []);
		expect(await errorCodeOf(() => sources.create(reader, tenant, { organizationId: hidden, url: "https://example.com/x" }))).toEqual({
			code: "not_found",
			values: {},
		});
		expect(fetcher.requested).toEqual([]);
	});

	it("registers a source only once per organization and URL", async () => {
		const tenant = await loadTenant();
		const owner = await ownerOf();
		const organizationId = await createOrganization(tenant, `重複-${crypto.randomUUID()}`);
		const fetcher = new FakeFetcher();
		const sources = new KnowledgeSourceUseCase(repositories, clock, fetcher);
		const url = `https://example.com/kb/${crypto.randomUUID()}`;
		fetcher.pages.set(url, { title: "題名", body: "本文" });
		await sources.create(owner, tenant, { organizationId, url });
		expect(await errorCodeOf(() => sources.create(owner, tenant, { organizationId, url }))).toEqual({ code: "source_taken", values: {} });
	});
});

describe("knowledge question use case", () => {
	it("answers from the visible organizations only and cites the version it used", async () => {
		const tenant = await loadTenant();
		const owner = await ownerOf();
		const salesOrganization = await createOrganization(tenant, `営業-${crypto.randomUUID()}`);
		const secretOrganization = await createOrganization(tenant, `経営-${crypto.randomUUID()}`);
		const fetcher = new FakeFetcher();
		const sources = new KnowledgeSourceUseCase(repositories, clock, fetcher);
		const visibleUrl = `https://example.com/kb/${crypto.randomUUID()}`;
		const hiddenUrl = `https://example.com/kb/${crypto.randomUUID()}`;
		fetcher.pages.set(visibleUrl, { title: "返品ルール", body: "返品の期限は30日以内です。" });
		fetcher.pages.set(hiddenUrl, { title: "返品方針の社外秘", body: "返品の期限は90日です（社外秘）。" });
		const visible = await sources.create(owner, tenant, { organizationId: salesOrganization, url: visibleUrl });
		await sources.create(owner, tenant, { organizationId: secretOrganization, url: hiddenUrl });

		const model = new InMemoryAnswerGenerator("返品の期限は30日以内です[1]。");
		const questions = new KnowledgeQuestionUseCase(repositories, clock, model, new D1BillingRepository(env.DB), true);
		const reader = memberOf(tenant, [salesOrganization]);
		const answer = await questions.ask(reader, tenant, { question: "返品の期限は何日ですか" });

		expect(model.calls).toHaveLength(1);
		expect(model.calls[0].documents.map((document) => document.title)).toEqual(["返品ルール"]);
		expect(model.calls[0].documents[0]).toMatchObject({ versionNumber: 1 });
		expect(answer).toMatchObject({
			status: "answered",
			answer: "返品の期限は30日以内です[1]。",
			citations: [{ number: 1, sourceId: visible.id, url: visibleUrl, title: "返品ルール", versionNumber: 1 }],
		});
	});

	it("never searches, answers from, or cites another tenant's documents, even when the reader holds that tenant's organization id", async () => {
		const tenant = await loadTenant();
		const otherTenant: Tenant = {
			id: crypto.randomUUID(),
			slug: `other-${crypto.randomUUID()}`,
			name: "別テナント",
			websiteUrl: null,
			status: "active",
			notificationEmail: null,
			createdAt: "2026-12-26T00:00:00.000Z",
		};
		await env.DB.prepare("INSERT INTO tenants (id,slug,name,website_url,status,notification_email,created_at) VALUES (?,?,?,?,?,?,?)")
			.bind(otherTenant.id, otherTenant.slug, otherTenant.name, null, otherTenant.status, null, otherTenant.createdAt)
			.run();
		const otherOrganizationId = await createOrganization(otherTenant, `別組織-${crypto.randomUUID()}`);
		const fetcher = new FakeFetcher();
		const url = `https://example.com/kb/${crypto.randomUUID()}`;
		fetcher.pages.set(url, { title: "他社専用マニュアル", body: "他社専用マニュアルの承認期限は5営業日です。" });
		await new KnowledgeSourceUseCase(repositories, clock, fetcher).create(memberOf(otherTenant, [otherOrganizationId]), otherTenant, {
			organizationId: otherOrganizationId,
			url,
		});

		const model = new InMemoryAnswerGenerator("承認期限は5営業日です[1]。");
		const questions = new KnowledgeQuestionUseCase(repositories, clock, model, new D1BillingRepository(env.DB), true);
		const question = { question: "他社専用マニュアルの承認期限は何日ですか" };
		const otherTenantReader = memberOf(otherTenant, [otherOrganizationId]);
		expect(await questions.ask(otherTenantReader, otherTenant, question)).toMatchObject({ status: "answered", citations: [{ title: "他社専用マニュアル" }] });
		expect(model.calls).toHaveLength(1);

		const reader = memberOf(tenant, [otherOrganizationId]);
		expect(await questions.ask(reader, tenant, question)).toMatchObject({ status: "no_evidence", answer: null, citations: [] });
		expect(await questions.ask(await ownerOf(), tenant, question)).toMatchObject({ status: "no_evidence", answer: null, citations: [] });
		expect(model.calls).toHaveLength(1);
	});

	it("gives no evidence, and does not call the model, when the only match is outside the reader's organizations", async () => {
		const tenant = await loadTenant();
		const reader = memberOf(tenant, []);
		const model = new InMemoryAnswerGenerator("答え[1]");
		const questions = new KnowledgeQuestionUseCase(repositories, clock, model, new D1BillingRepository(env.DB), true);
		const answer = await questions.ask(reader, tenant, { question: "返品の期限は何日ですか" });
		expect(answer).toMatchObject({ status: "no_evidence", answer: null, citations: [] });
		expect(model.calls).toHaveLength(0);
	});

	it("stores no evidence when the model cites no document it was given, and keeps only the markers it was allowed to cite", async () => {
		const tenant = await loadTenant();
		const owner = await ownerOf();
		const organizationId = await createOrganization(tenant, `勤怠-${crypto.randomUUID()}`);
		const fetcher = new FakeFetcher();
		const url = `https://example.com/kb/${crypto.randomUUID()}`;
		fetcher.pages.set(url, { title: "勤怠の締め", body: "勤怠の締めは毎月末日です。" });
		await new KnowledgeSourceUseCase(repositories, clock, fetcher).create(owner, tenant, { organizationId, url });
		const questions = (text: string) =>
			new KnowledgeQuestionUseCase(repositories, clock, new InMemoryAnswerGenerator(text), new D1BillingRepository(env.DB), true);

		const unknownOnly = await questions("勤怠の締めはいつですか。").ask(owner, tenant, { question: "勤怠の締めはいつですか" });
		expect(unknownOnly).toMatchObject({ status: "no_evidence", answer: null });

		const mixed = await questions("締めは毎月末日です[1][5]。").ask(owner, tenant, { question: "勤怠の締めはいつですか" });
		expect(mixed).toMatchObject({ status: "answered", answer: "締めは毎月末日です[1]。" });
		expect(mixed.citations.map((citation) => citation.number)).toEqual([1]);
	});

	it("does not fail on FTS5 syntax and matches short words through LIKE", async () => {
		const tenant = await loadTenant();
		const owner = await ownerOf();
		const organizationId = await createOrganization(tenant, `保守-${crypto.randomUUID()}`);
		const fetcher = new FakeFetcher();
		const url = `https://example.com/kb/${crypto.randomUUID()}`;
		fetcher.pages.set(url, { title: "PC保守", body: "PC保守の手順は社内の台帳に記録します。" });
		await new KnowledgeSourceUseCase(repositories, clock, fetcher).create(owner, tenant, { organizationId, url });
		const model = new InMemoryAnswerGenerator("手順は台帳に記録します[1]。");
		const questions = new KnowledgeQuestionUseCase(repositories, clock, model, new D1BillingRepository(env.DB), true);

		const hostile = await questions.ask(owner, tenant, { question: "\"AND\" OR NOT NEAR(*) col:^ {x} ( ) '' ＡＮＤ" });
		expect(hostile.status).toBe("no_evidence");
		const short = await questions.ask(owner, tenant, { question: "PC 保守" });
		expect(short).toMatchObject({ status: "answered", citations: [{ title: "PC保守" }] });
		expect(model.calls[0].documents[0].title).toBe("PC保守");
	});

	it("refuses to answer without a model when evidence exists, and records nothing", async () => {
		const tenant = await loadTenant();
		const owner = await ownerOf();
		const questions = new KnowledgeQuestionUseCase(repositories, clock, null, new D1BillingRepository(env.DB), true);
		expect(await errorCodeOf(() => questions.ask(owner, tenant, { question: "PC 保守" }))).toEqual({ code: "answer_unavailable", values: {} });
	});

	it("shows each reader only their own history, and withholds an answer whose cited document the reader can no longer view", async () => {
		const tenant = await loadTenant();
		const owner = await ownerOf();
		const reader = memberOf(tenant, [await createOrganization(tenant, `閲覧-${crypto.randomUUID()}`)]);
		const organizationId = reader.actor.viewableOrganizationIds[0];
		const fetcher = new FakeFetcher();
		const url = `https://example.com/kb/${crypto.randomUUID()}`;
		fetcher.pages.set(url, { title: "交通費", body: "交通費は実費を申請します。" });
		await new KnowledgeSourceUseCase(repositories, clock, fetcher).create(owner, tenant, { organizationId: organizationId, url });
		const questions = new KnowledgeQuestionUseCase(
			repositories,
			clock,
			new InMemoryAnswerGenerator("実費を申請します[1]。"),
			new D1BillingRepository(env.DB),
			true,
		);
		const asked = await questions.ask(reader, tenant, { question: "交通費はどう申請しますか" });
		expect(asked.status).toBe("answered");

		const readerHistory = await questions.history(reader, tenant, 100, 0);
		expect(readerHistory.items.find((item) => item.id === asked.id)).toMatchObject({
			withheld: false,
			answer: "実費を申請します[1]。",
			citations: [{ title: "交通費" }],
		});

		const ownerHistory = await questions.history(owner, tenant, 100, 0);
		expect(ownerHistory.items.some((item) => item.id === asked.id)).toBe(false);

		const formerReader = memberOf(tenant, []);
		const withheld = await questions.history(formerReader, tenant, 100, 0);
		expect(withheld.items.find((item) => item.id === asked.id)).toEqual({
			id: asked.id,
			question: "交通費はどう申請しますか",
			status: "answered",
			withheld: true,
			answer: null,
			citations: [],
			createdAt: expect.any(String),
		});
	});
});
