import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { D1SignUpAttemptRepository } from "./D1SignUpAttemptRepository";

describe("D1 sign-up attempt repository cleanup", () => {
	it("deletes attempts created before the boundary and keeps the boundary and newer attempts", async () => {
		const repository = new D1SignUpAttemptRepository(env.DB);
		const old = { id: `attempt-old-${crypto.randomUUID()}`, keyHash: "old-key", createdAt: "2026-12-31T11:59:59.999Z" };
		const boundary = { id: `attempt-boundary-${crypto.randomUUID()}`, keyHash: "boundary-key", createdAt: "2026-12-31T12:00:00.000Z" };
		const recent = { id: `attempt-recent-${crypto.randomUUID()}`, keyHash: "recent-key", createdAt: "2026-12-31T12:00:00.001Z" };
		await repository.insert(old);
		await repository.insert(boundary);
		await repository.insert(recent);

		await repository.deleteCreatedBefore("2026-12-31T12:00:00.000Z");

		const stored = await env.DB.prepare("SELECT id FROM sign_up_attempts WHERE id IN (?,?,?) ORDER BY id")
			.bind(old.id, boundary.id, recent.id)
			.all<{ id: string }>();
		expect(stored.results).toEqual([boundary.id, recent.id].sort().map((id) => ({ id })));
	});
});
