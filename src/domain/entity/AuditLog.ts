import type { AuditAction } from "../usecase/output";

export type AuditLog = {
	id: string;
	tenantId: string | null;
	actorUserId: string;
	action: AuditAction;
	targetType: string;
	targetId: string;
	targetLabel: string;
	createdAt: string;
};
