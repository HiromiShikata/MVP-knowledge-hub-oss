import { describe, expect, it } from "vitest";
import type { KnowledgeQuestion } from "../entity/Knowledge";
import type { Plan } from "../entity/Plan";
import type { Subscription } from "../entity/Subscription";
import type { Tenant } from "../entity/Tenant";
import type { AnswerGenerator } from "./adapter-interface/AnswerGenerator";
import type { BillingRepository } from "./adapter-interface/BillingRepository";
import type { Clock } from "./adapter-interface/Clock";
import type { KnowledgeQuestionRecord, KnowledgeRepository, KnowledgeSearchHit } from "./adapter-interface/KnowledgeRepository";
import type { Repositories } from "./adapter-interface/Repositories";
import type { CurrentUser } from "./CurrentUser";
import { DomainError } from "./DomainError";
import { KnowledgeQuestionUseCase } from "./KnowledgeQuestionUseCase";

const nowIso = "2026-12-28T12:00:00.000Z";
const periodEndIso = "2027-01-28T12:00:00.000Z";
const inPeriodIso = "2026-12-28T13:00:00.000Z";
const beforePeriodIso = "2026-11-30T00:00:00.000Z";
const clock: Clock = { now: () => new Date(nowIso) };

const tenant: Tenant = {
	id: "tenant-1",
	slug: "tenant-1",
	name: "サンプル株式会社",
	websiteUrl: null,
	status: "active",
	notificationEmail: null,
	createdAt: "2026-12-01T00:00:00.000Z",
};

const planWith = (questionLimitPerMonth: number): Plan => ({
	id: "plan-1",
	name: "Standard",
	monthlyPriceYenIncludingTax: 1,
	billingInterval: "month",
	questionLimitPerMonth,
	stripePriceId: "price_1",
});

const liveSubscription: Subscription = {
	stripeSubscriptionId: "sub_1",
	tenantId: "tenant-1",
	planId: "plan-1",
	stripeCustomerId: "cus_1",
	status: "active",
	cancelAtPeriodEnd: false,
	currentPeriodEnd: periodEndIso,
	endedAt: null,
	lastEventCreated: 0,
	createdAt: "2026-12-01T00:00:00.000Z",
	updatedAt: "2026-12-01T00:00:00.000Z",
};

const ownerOf = (): CurrentUser => ({
	user: {
		id: "owner-1",
		tenantId: "tenant-1",
		name: "Owner",
		email: "owner@example.com",
		passwordHash: null,
		isSuperAdmin: false,
		status: "active",
		consentedAt: null,
		createdAt: "2026-12-01T00:00:00.000Z",
	},
	tenant,
	actor: {
		userId: "owner-1",
		tenantId: "tenant-1",
		isSuperAdmin: false,
		viewableOrganizationIds: [],
		roles: [{ id: "role-owner", isOwner: true, permissions: [] }],
	},
});

const memberWithoutReadOf = (): CurrentUser => {
	const owner = ownerOf();
	return { ...owner, actor: { ...owner.actor, roles: [{ id: "role-member", isOwner: false, permissions: [] }] } };
};

const hit: KnowledgeSearchHit = {
	versionId: "version-1",
	sourceId: "source-1",
	organizationId: "org-1",
	url: "https://example.com/returns",
	versionNumber: 1,
	title: "返品ルール",
	body: "返品は受け付けません",
};

type QuotaEntry = { id: string; tenantId: string; countedAt: string };

const createFakes = (
	options: {
		live?: Subscription | null;
		plan?: Plan | null;
		hits?: KnowledgeSearchHit[];
		quotaEntries?: QuotaEntry[];
		searchFailures?: number;
		generate?: (call: number) => Promise<string>;
		limitEnabled?: boolean;
		storedRecords?: KnowledgeQuestionRecord[];
	} = {},
) => {
	const saved: { question: KnowledgeQuestion; citations: { citationNumber: number; versionId: string }[]; evidenceOrganizationIds: string[] }[] = [];
	const calls = { generator: 0, search: 0 };
	const quotaEntries: QuotaEntry[] = [...(options.quotaEntries ?? [])];
	const questions: KnowledgeQuestion[] = [];
	let searchFailuresLeft = options.searchFailures ?? 0;
	const countIn = (tenantId: string, period: { startsAt: string; endsAt: string }) =>
		quotaEntries.filter(
			({ tenantId: owner, countedAt }) =>
				owner === tenantId && Date.parse(countedAt) >= Date.parse(period.startsAt) && Date.parse(countedAt) < Date.parse(period.endsAt),
		).length;
	const knowledge: KnowledgeRepository = {
		listSources: async () => ({ items: [], total: 0 }),
		findSourceDetail: async () => null,
		listVersions: async () => ({ items: [], total: 0 }),
		findSource: async () => null,
		findSourceByOrganizationAndUrl: async () => null,
		findCurrentVersion: async () => null,
		createSource: async () => {},
		appendVersion: async () => {},
		touchFetched: async () => {},
		searchCurrentVersions: async () => {
			calls.search += 1;
			if (searchFailuresLeft > 0) {
				searchFailuresLeft -= 1;
				throw new Error("search unavailable");
			}
			return options.hits ?? [hit];
		},
		insertQuestion: async (question, citations, evidenceOrganizationIds) => {
			questions.push(question);
			saved.push({ question, citations, evidenceOrganizationIds });
		},
		listQuestionsByUser: async (tenantId, userId) => {
			const hits = options.hits ?? [hit];
			const fromSaved = saved
				.filter(({ question }) => question.tenantId === tenantId && question.userId === userId)
				.map(
					({ question, citations, evidenceOrganizationIds }): KnowledgeQuestionRecord => ({
						question,
						evidenceOrganizationIds,
						citations: citations.map((citation) => {
							const source = hits.find((candidate) => candidate.versionId === citation.versionId) ?? hit;
							return {
								citationNumber: citation.citationNumber,
								versionId: source.versionId,
								versionNumber: source.versionNumber,
								title: source.title,
								sourceId: source.sourceId,
								organizationId: source.organizationId,
								url: source.url,
							};
						}),
					}),
				);
			const items = [...(options.storedRecords ?? []).filter((record) => record.question.userId === userId), ...fromSaved];
			return { items, total: items.length };
		},
		reserveQuestionQuota: async (entry, period, limit) => {
			if (countIn(entry.tenantId, period) >= limit) return false;
			quotaEntries.push({ id: entry.id, tenantId: entry.tenantId, countedAt: entry.countedAt });
			return true;
		},
		releaseQuestionQuota: async (id) => {
			const index = quotaEntries.findIndex((entry) => entry.id === id);
			if (index >= 0) quotaEntries.splice(index, 1);
		},
		countQuestionQuota: async (tenantId, period) => countIn(tenantId, period),
	};
	const repositories = { knowledge } as unknown as Repositories;
	const billing: BillingRepository = {
		findPlanById: async () => (options.plan === undefined ? planWith(1) : options.plan),
		findLiveSubscriptionByTenant: async () => (options.live === undefined ? null : options.live),
		hasProcessedEvent: async () => false,
		applyWebhookEvent: async () => {},
		findCheckoutSession: async () => null,
		reserveCheckoutSession: async () => true,
		completeCheckoutSession: async () => {},
	};
	const answers: AnswerGenerator = {
		generate: async () => {
			calls.generator += 1;
			return options.generate ? options.generate(calls.generator) : "返品は受け付けません [1]";
		},
	};
	const usecase = new KnowledgeQuestionUseCase(repositories, clock, answers, billing, options.limitEnabled ?? true);
	return { usecase, calls, quotaEntries, questions };
};

const askInput = { question: "返品" };

describe("KnowledgeQuestionUseCase.ask with a question limit", () => {
	it("refuses a question once the quota of the period is full, before searching or calling the generator", async () => {
		const { usecase, calls, quotaEntries } = createFakes({
			live: liveSubscription,
			plan: planWith(1),
			quotaEntries: [{ id: "question-old", tenantId: "tenant-1", countedAt: inPeriodIso }],
		});

		await expect(usecase.ask(ownerOf(), tenant, askInput)).rejects.toMatchObject({
			code: "question_limit_reached",
			values: { limit: 1, used: 1, remaining: 0, resetAt: periodEndIso },
		});
		expect(calls).toEqual({ generator: 0, search: 0 });
		expect(quotaEntries).toHaveLength(1);
	});

	it("treats a live subscription whose plan row is missing as an unexpected error, not as a refusal, and calls neither the search nor the generator", async () => {
		const { usecase, calls } = createFakes({ live: liveSubscription, plan: null });

		const failure = await usecase.ask(ownerOf(), tenant, askInput).catch((error: unknown) => error);
		expect(failure).toBeInstanceOf(Error);
		expect(failure).not.toBeInstanceOf(DomainError);
		expect(calls).toEqual({ generator: 0, search: 0 });
	});

	it("answers every question without a limit when the tenant has no live subscription", async () => {
		const { usecase, calls } = createFakes({
			live: null,
			quotaEntries: [
				{ id: "question-1", tenantId: "tenant-1", countedAt: inPeriodIso },
				{ id: "question-2", tenantId: "tenant-1", countedAt: inPeriodIso },
				{ id: "question-3", tenantId: "tenant-1", countedAt: inPeriodIso },
			],
		});

		expect(await usecase.ask(ownerOf(), tenant, askInput)).toMatchObject({ status: "answered" });
		expect(await usecase.ask(ownerOf(), tenant, askInput)).toMatchObject({ status: "answered" });
		expect(calls.generator).toBe(2);
	});

	it("stops after as many answered questions as the plan allows and refuses the next one", async () => {
		const { usecase, calls } = createFakes({ live: liveSubscription, plan: planWith(2) });

		expect(await usecase.ask(ownerOf(), tenant, askInput)).toMatchObject({ status: "answered" });
		expect(await usecase.ask(ownerOf(), tenant, askInput)).toMatchObject({ status: "answered" });
		await expect(usecase.ask(ownerOf(), tenant, askInput)).rejects.toMatchObject({
			code: "question_limit_reached",
			values: { limit: 2, used: 2, remaining: 0, resetAt: periodEndIso },
		});
		expect(calls.generator).toBe(2);
	});

	it("releases the reservation when the answer generator fails, so the next question is allowed", async () => {
		const { usecase, quotaEntries } = createFakes({
			live: liveSubscription,
			plan: planWith(1),
			generate: async (call) => {
				if (call === 1) throw new DomainError("answer_unavailable");
				return "返品は受け付けません [1]";
			},
		});

		await expect(usecase.ask(ownerOf(), tenant, askInput)).rejects.toMatchObject({ code: "answer_unavailable" });
		expect(quotaEntries).toHaveLength(0);
		expect(await usecase.ask(ownerOf(), tenant, askInput)).toMatchObject({ status: "answered" });
		expect(quotaEntries).toHaveLength(1);
	});

	it("records a question whose model output cannot be parsed as no_evidence and counts it toward the quota", async () => {
		const { usecase, calls } = createFakes({
			live: liveSubscription,
			plan: planWith(1),
			generate: async () => "根拠がありません",
		});

		expect(await usecase.ask(ownerOf(), tenant, askInput)).toMatchObject({ status: "no_evidence", answer: null, citations: [] });
		await expect(usecase.ask(ownerOf(), tenant, askInput)).rejects.toMatchObject({ code: "question_limit_reached" });
		expect(calls.generator).toBe(1);
	});

	it("records a question with no evidence as no_evidence and counts it toward the quota without calling the generator", async () => {
		const { usecase, calls } = createFakes({ live: liveSubscription, plan: planWith(1), hits: [] });

		expect(await usecase.ask(ownerOf(), tenant, askInput)).toMatchObject({ status: "no_evidence", answer: null, citations: [] });
		await expect(usecase.ask(ownerOf(), tenant, askInput)).rejects.toMatchObject({ code: "question_limit_reached" });
		expect(calls.generator).toBe(0);
	});

	it("does not count a question whose evidence search fails", async () => {
		const { usecase, calls, quotaEntries } = createFakes({ live: liveSubscription, plan: planWith(1), searchFailures: 1 });

		await expect(usecase.ask(ownerOf(), tenant, askInput)).rejects.toThrow("search unavailable");
		expect(quotaEntries).toHaveLength(0);
		expect(await usecase.ask(ownerOf(), tenant, askInput)).toMatchObject({ status: "answered" });
		expect(calls.generator).toBe(1);
	});

	it("lets only as many concurrent questions through as the quota has room for, and calls the generator once", async () => {
		const { usecase, calls } = createFakes({ live: liveSubscription, plan: planWith(1) });

		const results = await Promise.allSettled([usecase.ask(ownerOf(), tenant, askInput), usecase.ask(ownerOf(), tenant, askInput)]);

		const fulfilled = results.filter((result) => result.status === "fulfilled");
		const rejected = results.filter((result): result is PromiseRejectedResult => result.status === "rejected");
		expect(fulfilled).toHaveLength(1);
		expect(rejected).toHaveLength(1);
		expect(rejected[0].reason).toMatchObject({ code: "question_limit_reached" });
		expect(calls.generator).toBe(1);
	});
});

describe("KnowledgeQuestionUseCase.quota", () => {
	it.each([
		{
			name: "a tenant without a live subscription",
			live: null,
			limit: 1,
			quotaEntries: [
				{ id: "question-1", tenantId: "tenant-1", countedAt: inPeriodIso },
				{ id: "question-2", tenantId: "tenant-1", countedAt: inPeriodIso },
			],
			expected: { limit: null, used: 0, remaining: null, resetAt: null },
		},
		{
			name: "a tenant with an unused quota",
			live: liveSubscription,
			limit: 3,
			quotaEntries: [],
			expected: { limit: 3, used: 0, remaining: 3, resetAt: periodEndIso },
		},
		{
			name: "a tenant with part of the quota used",
			live: liveSubscription,
			limit: 3,
			quotaEntries: [{ id: "question-1", tenantId: "tenant-1", countedAt: inPeriodIso }],
			expected: { limit: 3, used: 1, remaining: 2, resetAt: periodEndIso },
		},
		{
			name: "a tenant whose used count exceeds the limit",
			live: liveSubscription,
			limit: 1,
			quotaEntries: [
				{ id: "question-1", tenantId: "tenant-1", countedAt: inPeriodIso },
				{ id: "question-2", tenantId: "tenant-1", countedAt: inPeriodIso },
			],
			expected: { limit: 1, used: 2, remaining: 0, resetAt: periodEndIso },
		},
		{
			name: "a tenant whose questions all fall before the period",
			live: liveSubscription,
			limit: 3,
			quotaEntries: [{ id: "question-old", tenantId: "tenant-1", countedAt: beforePeriodIso }],
			expected: { limit: 3, used: 0, remaining: 3, resetAt: periodEndIso },
		},
	])("reports the quota for $name", async ({ live, limit, quotaEntries, expected }) => {
		const { usecase } = createFakes({ live, plan: planWith(limit), quotaEntries });
		expect(await usecase.quota(ownerOf(), tenant)).toEqual(expected);
	});

	it("reports a live subscription whose plan row is missing as an unexpected error rather than an empty quota", async () => {
		const { usecase } = createFakes({ live: liveSubscription, plan: null });
		const failure = await usecase.quota(ownerOf(), tenant).catch((error: unknown) => error);
		expect(failure).toBeInstanceOf(Error);
		expect(failure).not.toBeInstanceOf(DomainError);
	});

	it("refuses the quota to a member who does not hold knowledge.read", async () => {
		const { usecase } = createFakes({ live: liveSubscription, plan: planWith(1) });
		await expect(usecase.quota(memberWithoutReadOf(), tenant)).rejects.toMatchObject({ code: "forbidden" });
	});
});

describe("KnowledgeQuestionUseCase with the question limit switched off", () => {
	it("neither refuses nor counts a question when the plan quota is already used up", async () => {
		const { usecase, calls, quotaEntries } = createFakes({
			live: liveSubscription,
			plan: planWith(1),
			quotaEntries: [{ id: "question-old", tenantId: "tenant-1", countedAt: inPeriodIso }],
			limitEnabled: false,
		});

		expect(await usecase.ask(ownerOf(), tenant, askInput)).toMatchObject({ status: "answered" });
		expect(calls.generator).toBe(1);
		expect(quotaEntries).toHaveLength(1);
	});

	it("does not read the plan of the live subscription while the switch is off", async () => {
		const { usecase, calls } = createFakes({ live: liveSubscription, plan: null, limitEnabled: false });

		expect(await usecase.ask(ownerOf(), tenant, askInput)).toMatchObject({ status: "answered" });
		expect(calls.generator).toBe(1);
	});

	it("reports no quota while the switch is off, even when the plan quota is used up", async () => {
		const { usecase } = createFakes({
			live: liveSubscription,
			plan: planWith(1),
			quotaEntries: [{ id: "question-old", tenantId: "tenant-1", countedAt: inPeriodIso }],
			limitEnabled: false,
		});

		expect(await usecase.quota(ownerOf(), tenant)).toEqual({ limit: null, used: 0, remaining: null, resetAt: null });
	});
});

const docA: KnowledgeSearchHit = {
	versionId: "version-a",
	sourceId: "source-a",
	organizationId: "org-a",
	url: "https://example.com/a",
	versionNumber: 1,
	title: "返品ルールA",
	body: "返品は受け付けません",
};
const docB: KnowledgeSearchHit = {
	versionId: "version-b",
	sourceId: "source-b",
	organizationId: "org-b",
	url: "https://example.com/b",
	versionNumber: 1,
	title: "返品ルールB",
	body: "返品の期限は30日です",
};

const readerWith = (viewableOrganizationIds: string[]): CurrentUser => {
	const owner = ownerOf();
	return {
		...owner,
		actor: {
			...owner.actor,
			roles: [{ id: "role-reader", isOwner: false, permissions: ["knowledge.read"] }],
			viewableOrganizationIds,
		},
	};
};

describe("KnowledgeQuestionUseCase.history with documents used for generation", () => {
	it("shows an answer while every document used to generate it stays in the reader's scope", async () => {
		const { usecase } = createFakes({ hits: [docA, docB] });
		await usecase.ask(readerWith(["org-a", "org-b"]), tenant, askInput);

		const history = await usecase.history(readerWith(["org-a", "org-b"]), tenant, 10, 0);

		expect(history.items).toEqual([
			expect.objectContaining({ withheld: false, answer: "返品は受け付けません [1]", citations: [expect.objectContaining({ sourceId: "source-a" })] }),
		]);
	});

	it("withholds an answer when a document used to generate it, though not cited, is outside the reader's scope", async () => {
		const { usecase } = createFakes({ hits: [docA, docB] });
		await usecase.ask(readerWith(["org-a", "org-b"]), tenant, askInput);

		const history = await usecase.history(readerWith(["org-a"]), tenant, 10, 0);

		expect(history.items).toEqual([expect.objectContaining({ withheld: true, answer: null, citations: [] })]);
	});

	it("withholds a question stored without the scope of the documents it used", async () => {
		const legacy: KnowledgeQuestionRecord = {
			question: {
				id: "question-legacy",
				tenantId: tenant.id,
				userId: "owner-1",
				question: "返品",
				status: "answered",
				answer: "返品は受け付けません",
				createdAt: nowIso,
			},
			citations: [
				{
					citationNumber: 1,
					versionId: docA.versionId,
					versionNumber: 1,
					title: docA.title,
					sourceId: docA.sourceId,
					organizationId: "org-a",
					url: docA.url,
				},
			],
			evidenceOrganizationIds: null,
		};
		const { usecase } = createFakes({ storedRecords: [legacy] });

		const history = await usecase.history(readerWith(["org-a", "org-b"]), tenant, 10, 0);

		expect(history.items).toEqual([expect.objectContaining({ id: "question-legacy", withheld: true, answer: null, citations: [] })]);
	});
});
