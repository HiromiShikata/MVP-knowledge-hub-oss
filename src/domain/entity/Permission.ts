export type Permission = { code: PermissionCode; label: string };
export const permissionCodes = [
	"tenant.manage",
	"member.manage",
	"role.manage",
	"knowledgeSource.manage",
	"knowledge.read",
	"setting.manage",
	"auditLog.read",
] as const;
export type PermissionCode = (typeof permissionCodes)[number];
export const permissionLabels: Record<PermissionCode, string> = {
	"tenant.manage": "テナント管理",
	"member.manage": "メンバー管理",
	"role.manage": "ロール管理",
	"knowledgeSource.manage": "ナレッジ源管理",
	"knowledge.read": "ナレッジ閲覧と質問",
	"setting.manage": "設定管理",
	"auditLog.read": "監査ログ閲覧",
};
