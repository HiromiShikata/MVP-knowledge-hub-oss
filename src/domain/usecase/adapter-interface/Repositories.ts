import type { AccountInvitationRepository } from "./AccountInvitationRepository";
import type { AuditLogRepository } from "./AuditLogRepository";
import type { KnowledgeRepository } from "./KnowledgeRepository";
import type { OrganizationRepository } from "./OrganizationRepository";
import type { PasswordLoginAttemptRepository } from "./PasswordLoginAttemptRepository";
import type { RoleRepository } from "./RoleRepository";
import type { SecondFactorChallengeRepository } from "./SecondFactorChallengeRepository";
import type { SessionRepository } from "./SessionRepository";
import type { TenantRepository } from "./TenantRepository";
import type { TenantTwoFactorPolicyRepository } from "./TenantTwoFactorPolicyRepository";
import type { UserBackupCodeRepository } from "./UserBackupCodeRepository";
import type { UserRepository } from "./UserRepository";
import type { UserTwoFactorRepository } from "./UserTwoFactorRepository";

export type Repositories = {
	tenants: TenantRepository;
	users: UserRepository;
	roles: RoleRepository;
	organizations: OrganizationRepository;
	sessions: SessionRepository;
	invitations: AccountInvitationRepository;
	auditLogs: AuditLogRepository;
	knowledge: KnowledgeRepository;
	twoFactors?: UserTwoFactorRepository;
	backupCodes?: UserBackupCodeRepository;
	secondFactorChallenges?: SecondFactorChallengeRepository;
	twoFactorPolicies?: TenantTwoFactorPolicyRepository;
	passwordLoginAttempts?: PasswordLoginAttemptRepository;
};
