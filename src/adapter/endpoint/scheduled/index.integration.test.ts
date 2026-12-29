import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { handleScheduled } from "./index";

describe("handleScheduled", () => {
	it("completes against the migrated database while no scheduled job is registered", async () => {
		await expect(handleScheduled({ DB: env.DB })).resolves.toBeUndefined();
	});
});
