import type { AccountInvitationRepository } from "./AccountInvitationRepository";
import type { AuditLogRepository } from "./AuditLogRepository";
import type { KnowledgeRepository } from "./KnowledgeRepository";
import type { OrganizationRepository } from "./OrganizationRepository";
import type { RoleRepository } from "./RoleRepository";
import type { SessionRepository } from "./SessionRepository";
import type { TenantRepository } from "./TenantRepository";
import type { UserRepository } from "./UserRepository";

export type Repositories = {
	tenants: TenantRepository;
	users: UserRepository;
	roles: RoleRepository;
	organizations: OrganizationRepository;
	sessions: SessionRepository;
	invitations: AccountInvitationRepository;
	auditLogs: AuditLogRepository;
	knowledge: KnowledgeRepository;
};
