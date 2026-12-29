import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { D1ErrorNotificationRepository } from "./D1ErrorNotificationRepository";

const now = "2026-12-28T10:00:00.000Z";

describe("D1ErrorNotificationRepository.recordOccurrence", () => {
	it("returns 1 to 6 exactly once each for six simultaneous occurrences of the same error", async () => {
		const repository = new D1ErrorNotificationRepository(env.DB);
		const input = { fingerprint: "fp-parallel", day: "2026-12-28", source: "api GET", kind: "TypeError" };

		const counts = await Promise.all([1, 2, 3, 4, 5, 6].map(() => repository.recordOccurrence(input)));

		expect([...counts].sort((left, right) => left - right)).toEqual([1, 2, 3, 4, 5, 6]);
		const row = await env.DB.prepare("SELECT occurrences FROM error_notifications WHERE fingerprint='fp-parallel' AND day='2026-12-28'").first<{
			occurrences: number;
		}>();
		expect(row?.occurrences).toBe(6);
	});

	it("starts the count again for the same error on the next UTC day", async () => {
		const repository = new D1ErrorNotificationRepository(env.DB);
		await repository.recordOccurrence({ fingerprint: "fp-day", day: "2026-12-28", source: "api GET", kind: "TypeError" });

		const next = await repository.recordOccurrence({ fingerprint: "fp-day", day: "2026-12-29", source: "api GET", kind: "TypeError" });

		expect(next).toBe(1);
	});
});

describe("D1ErrorNotificationRepository.listFrequentErrors", () => {
	it("lists only the errors of the given day that reached the minimum occurrences, with source and kind", async () => {
		const repository = new D1ErrorNotificationRepository(env.DB);
		const day = "2026-12-20";
		for (let attempt = 0; attempt < 4; attempt += 1) {
			await repository.recordOccurrence({ fingerprint: "fp-frequent", day, source: "api POST", kind: "RangeError" });
		}
		for (let attempt = 0; attempt < 3; attempt += 1) {
			await repository.recordOccurrence({ fingerprint: "fp-rare", day, source: "api POST", kind: "SyntaxError" });
		}
		await repository.recordOccurrence({ fingerprint: "fp-other-day", day: "2026-12-21", source: "api POST", kind: "Error" });

		const frequent = await repository.listFrequentErrors({ day, minimumOccurrences: 4 });

		expect(frequent).toEqual([{ source: "api POST", kind: "RangeError", occurrences: 4 }]);
	});
});

describe("D1ErrorNotificationRepository digest claims", () => {
	it("lets exactly one of several simultaneous claims of a day take it", async () => {
		const repository = new D1ErrorNotificationRepository(env.DB);

		const results = await Promise.all([1, 2, 3, 4].map(() => repository.claimDigest({ day: "2026-12-11", now })));

		expect(results.filter(Boolean)).toHaveLength(1);
	});

	it("does not take a day again once it is marked sent", async () => {
		const repository = new D1ErrorNotificationRepository(env.DB);
		expect(await repository.claimDigest({ day: "2026-12-12", now })).toBe(true);
		await repository.markDigestSent("2026-12-12");

		expect(await repository.claimDigest({ day: "2026-12-12", now })).toBe(false);
	});

	it("lists only the days whose digest is marked failed", async () => {
		const repository = new D1ErrorNotificationRepository(env.DB);
		expect(await repository.claimDigest({ day: "2026-12-14", now })).toBe(true);
		await repository.markDigestFailed("2026-12-14");
		expect(await repository.claimDigest({ day: "2026-12-15", now })).toBe(true);
		await repository.markDigestSent("2026-12-15");

		const failed = await repository.listFailedDigestDays();

		expect(failed).toContain("2026-12-14");
		expect(failed).not.toContain("2026-12-15");
	});

	it("takes a day again after it is marked failed, and does not take a day still marked sending", async () => {
		const repository = new D1ErrorNotificationRepository(env.DB);
		expect(await repository.claimDigest({ day: "2026-12-13", now })).toBe(true);
		expect(await repository.claimDigest({ day: "2026-12-13", now })).toBe(false);

		await repository.markDigestFailed("2026-12-13");

		expect(await repository.claimDigest({ day: "2026-12-13", now })).toBe(true);
	});
});
