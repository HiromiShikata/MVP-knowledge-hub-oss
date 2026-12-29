import { describe, expect, it } from "vitest";
import { visibleNavigationItems } from "./navigation";

describe("visibleNavigationItems", () => {
	it.each([
		{ name: "shows only the items whose permission is held", permissions: ["knowledge.read"], labels: ["ナレッジ"] },
		{ name: "shows nothing when no permission is held", permissions: [], labels: [] },
		{
			name: "shows every item for a holder of all permissions",
			permissions: ["tenant.manage", "member.manage", "role.manage", "knowledgeSource.manage", "knowledge.read", "setting.manage", "auditLog.read"],
			labels: ["ナレッジ", "ユーザー", "ロールと権限", "監査ログ"],
		},
	] as const)("$name", ({ permissions, labels }) => {
		expect(visibleNavigationItems([...permissions]).map((item) => item.label)).toEqual(labels);
	});
});
