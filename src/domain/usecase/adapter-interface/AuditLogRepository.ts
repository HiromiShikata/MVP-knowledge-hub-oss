import type { AuditLog } from "../../entity/AuditLog";

export type AuditLogWithActor = AuditLog & { actorName: string };

export interface AuditLogRepository {
	insert(auditLog: AuditLog): Promise<void>;
	listByTenant(tenantId: string, limit: number, offset: number): Promise<{ items: AuditLogWithActor[]; total: number }>;
}
