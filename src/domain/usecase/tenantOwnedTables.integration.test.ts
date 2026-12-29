import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { globalTables, tenantOwnedTables } from "./tenantOwnedTables";

describe("tenant owned tables", () => {
	it("lists every table of the migrated database exactly once as tenant owned or global", async () => {
		const { results } = await env.DB.prepare(
			"SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name <> 'd1_migrations' ORDER BY name",
		).all<{ name: string }>();
		const migratedTables = results.map((row) => row.name);
		const classified = [...tenantOwnedTables, ...globalTables].sort();

		expect(new Set(classified).size).toBe(classified.length);
		expect(classified).toEqual(migratedTables);
	});
});
