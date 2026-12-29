import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import worker from "./index";

describe("worker entry", () => {
	it("runs the scheduled handler against the migrated database", async () => {
		await expect(worker.scheduled({} as ScheduledController, { DB: env.DB })).resolves.toBeUndefined();
	});
});
