import { describe, expect, it } from "vitest";
import { tenantOwnedTables } from "../usecase/tenantOwnedTables";
import { isContractEndEnabled, isDeletionDue, retentionMilliseconds, tenantDeletionOrder, tenantTablePolicies } from "./tenantDataPolicy";

const dayMilliseconds = 24 * 60 * 60 * 1000;
const now = new Date("2026-12-29T00:00:00.000Z");
const endedDaysAgo = (days: number, extraMilliseconds = 0) => new Date(now.getTime() - days * dayMilliseconds - extraMilliseconds).toISOString();

describe("tenant data policy", () => {
	it("decides export or exclusion for every tenant owned table", () => {
		expect(Object.keys(tenantTablePolicies).sort()).toEqual([...tenantOwnedTables].sort());
	});

	it("keeps credentials, sessions and checkout links out of the export", () => {
		const exported = Object.values(tenantTablePolicies).filter((policy) => policy.exported);
		for (const policy of exported) {
			for (const column of policy.columns) expect(column).not.toMatch(/password|token|secret|session/i);
		}
		expect(tenantTablePolicies.sessions.exported).toBe(false);
		expect(tenantTablePolicies.checkout_sessions.exported).toBe(false);
		expect(tenantTablePolicies.password_resets.exported).toBe(false);
		expect(tenantTablePolicies.users).toMatchObject({ exported: true, excludedColumns: ["password_hash"] });
		expect(tenantTablePolicies.account_invitations).toMatchObject({ exported: true, excludedColumns: ["token_hash"] });
	});

	it("exports the sign-up record with the accepted terms version and without its credentials", () => {
		expect(tenantTablePolicies.sign_up_requests).toMatchObject({
			exported: true,
			scope: "tenant_column",
			columns: expect.arrayContaining(["company_name", "terms_version", "consented_at"]),
			excludedColumns: ["password_hash", "token_hash"],
		});
	});

	it("does not export the full-text index, which is derived from the knowledge versions", () => {
		expect(tenantTablePolicies.knowledge_document_search.exported).toBe(false);
		expect(tenantTablePolicies.knowledge_document_search_data.scope).toBeNull();
	});

	it("deletes every table that holds tenant rows before the tables it scopes through", () => {
		const scoped = tenantOwnedTables.filter((table) => tenantTablePolicies[table].scope !== null);
		expect([...tenantDeletionOrder].sort()).toEqual([...scoped].sort());
		const position = (table: string) => tenantDeletionOrder.indexOf(table as (typeof tenantDeletionOrder)[number]);
		expect(position("sessions")).toBeLessThan(position("users"));
		expect(position("user_roles")).toBeLessThan(position("users"));
		expect(position("role_permissions")).toBeLessThan(position("roles"));
		expect(position("knowledge_document_search")).toBeLessThan(position("knowledge_document_versions"));
		expect(position("users")).toBeLessThan(position("tenants"));
	});

	it.each([
		{ name: "89 days after the period end", latestEndedAt: endedDaysAgo(89), hasLiveSubscription: false, due: false },
		{ name: "exactly 90 days after the period end", latestEndedAt: endedDaysAgo(90), hasLiveSubscription: false, due: false },
		{ name: "90 days and 1 millisecond after the period end", latestEndedAt: endedDaysAgo(90, 1), hasLiveSubscription: false, due: true },
		{ name: "91 days after the period end", latestEndedAt: endedDaysAgo(91), hasLiveSubscription: false, due: true },
		{ name: "91 days after, but contracted again", latestEndedAt: endedDaysAgo(91), hasLiveSubscription: true, due: false },
		{ name: "91 days after, payment failed but still a live contract", latestEndedAt: endedDaysAgo(91), hasLiveSubscription: true, due: false },
		{ name: "never ended", latestEndedAt: null, hasLiveSubscription: false, due: false },
	])("judges $name as due=$due", ({ latestEndedAt, hasLiveSubscription, due }) => {
		expect(isDeletionDue({ tenantId: "tenant-example", latestEndedAt, hasLiveSubscription }, now)).toBe(due);
	});

	it("uses 90 days of UTC milliseconds as the retention", () => {
		expect(retentionMilliseconds).toBe(90 * dayMilliseconds);
	});

	it.each([
		{ value: "true", enabled: true },
		{ value: "false", enabled: false },
		{ value: "enabled", enabled: false },
		{ value: undefined, enabled: false },
	])("treats CONTRACT_END_ENABLED $value as enabled=$enabled", ({ value, enabled }) => {
		expect(isContractEndEnabled(value)).toBe(enabled);
	});
});
