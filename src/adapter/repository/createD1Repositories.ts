import type { Repositories } from "../../domain/usecase/adapter-interface/Repositories";
import { D1AccountInvitationRepository } from "./D1AccountInvitationRepository";
import { D1AuditLogRepository } from "./D1AuditLogRepository";
import { D1KnowledgeRepository } from "./D1KnowledgeRepository";
import { D1OrganizationRepository } from "./D1OrganizationRepository";
import { D1RoleRepository } from "./D1RoleRepository";
import { D1SessionRepository } from "./D1SessionRepository";
import { D1TenantRepository } from "./D1TenantRepository";
import { D1UserRepository } from "./D1UserRepository";

export const createD1Repositories = (database: D1Database): Repositories => ({
	tenants: new D1TenantRepository(database),
	users: new D1UserRepository(database),
	roles: new D1RoleRepository(database),
	organizations: new D1OrganizationRepository(database),
	sessions: new D1SessionRepository(database),
	invitations: new D1AccountInvitationRepository(database),
	auditLogs: new D1AuditLogRepository(database),
	knowledge: new D1KnowledgeRepository(database),
});
