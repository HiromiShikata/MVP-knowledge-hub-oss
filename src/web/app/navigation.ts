import type { PermissionCode } from "../../../src/domain/entity/Permission";

export type NavigationItem = { label: string; path: string; permission: PermissionCode };

export const navigationItems: NavigationItem[] = [
	{ label: "ナレッジ", path: "/knowledge", permission: "knowledge.read" },
	{ label: "ユーザー", path: "/users", permission: "member.manage" },
	{ label: "ロールと権限", path: "/roles", permission: "role.manage" },
	{ label: "監査ログ", path: "/audit-logs", permission: "auditLog.read" },
];

export const visibleNavigationItems = (permissions: readonly PermissionCode[]): NavigationItem[] =>
	navigationItems.filter((item) => permissions.includes(item.permission));
