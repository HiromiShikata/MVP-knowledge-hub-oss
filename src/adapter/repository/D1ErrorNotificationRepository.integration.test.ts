import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { D1ErrorNotificationRepository } from "./D1ErrorNotificationRepository";

const now = "2026-12-28T10:00:00.000Z";
const staleBefore = "2026-12-28T09:50:00.000Z";

describe("D1ErrorNotificationRepository", () => {
	it("lets exactly one of several simultaneous claims send", async () => {
		const repository = new D1ErrorNotificationRepository(env.DB);

		const results = await Promise.all([1, 2, 3, 4].map(() => repository.claim({ fingerprint: "fp-parallel", day: "2026-12-28", now, staleBefore })));

		expect(results.filter(Boolean)).toHaveLength(1);
		const row = await env.DB.prepare("SELECT occurrences FROM error_notifications WHERE fingerprint='fp-parallel'").first<{ occurrences: number }>();
		expect(row?.occurrences).toBe(4);
	});

	it("does not send again after the mail is marked sent, and sends again after a failure is marked", async () => {
		const repository = new D1ErrorNotificationRepository(env.DB);
		expect(await repository.claim({ fingerprint: "fp-state", day: "2026-12-28", now, staleBefore })).toBe(true);
		await repository.markSent({ fingerprint: "fp-state", day: "2026-12-28" });
		expect(await repository.claim({ fingerprint: "fp-state", day: "2026-12-28", now, staleBefore })).toBe(false);

		await repository.markFailed({ fingerprint: "fp-state", day: "2026-12-28" });
		expect(await repository.claim({ fingerprint: "fp-state", day: "2026-12-28", now, staleBefore })).toBe(true);
	});

	it("reclaims a sending record older than the stale threshold and keeps a fresh one", async () => {
		const repository = new D1ErrorNotificationRepository(env.DB);
		await env.DB.prepare(
			"INSERT INTO error_notifications (fingerprint, day, state, occurrences, claimed_at) VALUES ('fp-stale','2026-12-28','sending',1,'2026-12-28T09:00:00.000Z')",
		).run();
		await env.DB.prepare(
			"INSERT INTO error_notifications (fingerprint, day, state, occurrences, claimed_at) VALUES ('fp-fresh','2026-12-28','sending',1,'2026-12-28T09:55:00.000Z')",
		).run();

		expect(await repository.claim({ fingerprint: "fp-stale", day: "2026-12-28", now, staleBefore })).toBe(true);
		expect(await repository.claim({ fingerprint: "fp-fresh", day: "2026-12-28", now, staleBefore })).toBe(false);
	});

	it("keeps a separate record for each UTC day", async () => {
		const repository = new D1ErrorNotificationRepository(env.DB);
		expect(await repository.claim({ fingerprint: "fp-day", day: "2026-12-28", now, staleBefore })).toBe(true);
		await repository.markSent({ fingerprint: "fp-day", day: "2026-12-28" });

		expect(await repository.claim({ fingerprint: "fp-day", day: "2026-12-29", now: "2026-12-29T00:00:00.000Z", staleBefore: "2026-12-28T23:50:00.000Z" })).toBe(
			true,
		);
	});
});
