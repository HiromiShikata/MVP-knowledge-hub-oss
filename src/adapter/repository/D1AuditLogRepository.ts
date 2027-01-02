import type { AuditLog } from "../../domain/entity/AuditLog";
import type { AuditLogRepository } from "../../domain/usecase/adapter-interface/AuditLogRepository";
import type { AuditAction } from "../../domain/usecase/output";

type AuditLogRow = {
	id: string;
	tenant_id: string;
	actor_user_id: string | null;
	action: AuditAction;
	target_type: string;
	target_id: string;
	target_label: string;
	created_at: string;
	actor_name: string | null;
};

export class D1AuditLogRepository implements AuditLogRepository {
	constructor(private readonly database: D1Database) {}

	async insert(auditLog: AuditLog) {
		await this.database
			.prepare("INSERT INTO audit_logs (id,tenant_id,actor_user_id,action,target_type,target_id,target_label,created_at) VALUES (?,?,?,?,?,?,?,?)")
			.bind(
				auditLog.id,
				auditLog.tenantId,
				auditLog.actorUserId,
				auditLog.action,
				auditLog.targetType,
				auditLog.targetId,
				auditLog.targetLabel,
				auditLog.createdAt,
			)
			.run();
	}

	async listByTenant(tenantId: string, limit: number, offset: number) {
		const { results } = await this.database
			.prepare(
				"SELECT a.*, u.name actor_name FROM audit_logs a LEFT JOIN users u ON u.id=a.actor_user_id WHERE a.tenant_id=? ORDER BY a.created_at DESC, a.rowid DESC LIMIT ? OFFSET ?",
			)
			.bind(tenantId, limit, offset)
			.all<AuditLogRow>();
		const count = await this.database.prepare("SELECT count(*) total FROM audit_logs WHERE tenant_id=?").bind(tenantId).first<{ total: number }>();
		return {
			total: count?.total ?? 0,
			items: results.map((row) => ({
				id: row.id,
				tenantId: row.tenant_id,
				actorUserId: row.actor_user_id,
				action: row.action,
				targetType: row.target_type,
				targetId: row.target_id,
				targetLabel: row.target_label,
				createdAt: row.created_at,
				actorName: row.actor_name ?? "",
			})),
		};
	}
}
