import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { tenantOwnedTables } from "../usecase/tenantOwnedTables";
import { tenantTablePolicies } from "./tenantDataPolicy";

describe("tenant data policy against the migrated schema", () => {
	it("decides every column of every exported table as exported or excluded", async () => {
		for (const table of tenantOwnedTables) {
			const policy = tenantTablePolicies[table];
			if (!policy.exported) continue;
			const { results } = await env.DB.prepare(`PRAGMA table_info(${table})`).all<{ name: string }>();
			const migrated = results.map((column) => column.name).sort();
			expect([...policy.columns, ...policy.excludedColumns].sort(), table).toEqual(migrated);
		}
	});

	it("keeps the exported and excluded columns of each exported table disjoint", () => {
		for (const policy of Object.values(tenantTablePolicies)) {
			if (!policy.exported) continue;
			expect(
				policy.columns.filter((column) => policy.excludedColumns.includes(column)),
				policy.table,
			).toEqual([]);
		}
	});
});
