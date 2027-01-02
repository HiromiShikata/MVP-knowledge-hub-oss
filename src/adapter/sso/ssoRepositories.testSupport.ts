import type { AccountInvitation } from "../../domain/entity/AccountInvitation";
import type { AuditLog } from "../../domain/entity/AuditLog";
import type { SecondFactorChallenge } from "../../domain/entity/SecondFactorChallenge";
import type { Session } from "../../domain/entity/Session";
import type { SsoTransaction } from "../../domain/entity/SsoTransaction";
import type { Tenant } from "../../domain/entity/Tenant";
import type { TenantSsoConfiguration } from "../../domain/entity/TenantSsoConfiguration";
import type { TenantTwoFactorPolicy } from "../../domain/entity/TenantTwoFactorPolicy";
import type { UserTwoFactor } from "../../domain/entity/UserTwoFactor";
import type { Repositories } from "../../domain/usecase/adapter-interface/Repositories";
import type { RoleWithPermissions } from "../../domain/usecase/adapter-interface/RoleRepository";
import type { UserWithAssignments } from "../../domain/usecase/adapter-interface/UserRepository";

export type MemoryState = {
	tenants: Tenant[];
	users: UserWithAssignments[];
	roles: RoleWithPermissions[];
	sessions: Session[];
	invitations: AccountInvitation[];
	auditLogs: AuditLog[];
	twoFactors: UserTwoFactor[];
	challenges: SecondFactorChallenge[];
	policies: TenantTwoFactorPolicy[];
	configurations: TenantSsoConfiguration[];
	transactions: SsoTransaction[];
};

export const createMemoryState = (): MemoryState => ({
	tenants: [],
	users: [],
	roles: [],
	sessions: [],
	invitations: [],
	auditLogs: [],
	twoFactors: [],
	challenges: [],
	policies: [],
	configurations: [],
	transactions: [],
});

const unused = (name: string) => async (): Promise<never> => {
	throw new Error(`${name} is not used by this flow`);
};

const upsertBy = <Item>(items: Item[], item: Item, matches: (candidate: Item) => boolean) => {
	const index = items.findIndex(matches);
	if (index === -1) items.push({ ...item });
	else items[index] = { ...item };
};

export const createMemoryRepositories = (state: MemoryState): Repositories => ({
	tenants: {
		findByIdOrSlug: async (idOrSlug: string) => {
			const tenant = state.tenants.find((candidate) => candidate.id === idOrSlug || candidate.slug === idOrSlug);
			return tenant ? { ...tenant } : null;
		},
		listWithMembership: unused("tenants.listWithMembership"),
		insert: unused("tenants.insert"),
		update: async (tenant: Tenant) => upsertBy(state.tenants, tenant, (candidate) => candidate.id === tenant.id),
	},
	users: {
		findById: async (id: string) => state.users.find((user) => user.id === id) ?? null,
		findByEmail: async (email: string) => state.users.find((user) => user.email.toLowerCase() === email.toLowerCase()) ?? null,
		listByTenant: unused("users.listByTenant"),
		listAll: unused("users.listAll"),
		insert: unused("users.insert"),
		update: async (user: UserWithAssignments) =>
			upsertBy(state.users, { ...state.users.find((candidate) => candidate.id === user.id), ...user }, (candidate) => candidate.id === user.id),
		replaceAssignments: unused("users.replaceAssignments"),
		saveImport: unused("users.saveImport"),
	},
	roles: {
		findById: unused("roles.findById"),
		listByTenant: unused("roles.listByTenant"),
		listByIds: async (ids: string[]) => state.roles.filter((role) => ids.includes(role.id)).map((role) => ({ ...role })),
		insert: unused("roles.insert"),
		update: unused("roles.update"),
	},
	organizations: {
		listByTenant: async () => [],
		save: unused("organizations.save"),
		delete: unused("organizations.delete"),
	},
	sessions: {
		findByTokenHash: async (tokenHash: string) => state.sessions.find((session) => session.tokenHash === tokenHash) ?? null,
		insert: async (session: Session) => void state.sessions.push({ ...session }),
		deleteByTokenHash: unused("sessions.deleteByTokenHash"),
		deleteByUser: unused("sessions.deleteByUser"),
	},
	invitations: {
		findByTokenHash: unused("invitations.findByTokenHash"),
		insert: unused("invitations.insert"),
		markUsed: unused("invitations.markUsed"),
		markAllUsedByUser: async (userId: string, usedAt: string) => {
			for (const invitation of state.invitations) if (invitation.userId === userId && invitation.usedAt === null) invitation.usedAt = usedAt;
		},
	},
	knowledge: {
		listSources: unused("knowledge.listSources"),
		findSourceDetail: unused("knowledge.findSourceDetail"),
		findSource: unused("knowledge.findSource"),
		findSourceByOrganizationAndUrl: unused("knowledge.findSourceByOrganizationAndUrl"),
		findCurrentVersion: unused("knowledge.findCurrentVersion"),
		listVersions: unused("knowledge.listVersions"),
		createSource: unused("knowledge.createSource"),
		appendVersion: unused("knowledge.appendVersion"),
		touchFetched: unused("knowledge.touchFetched"),
		searchCurrentVersions: unused("knowledge.searchCurrentVersions"),
		insertQuestion: unused("knowledge.insertQuestion"),
		listQuestionsByUser: unused("knowledge.listQuestionsByUser"),
		reserveQuestionQuota: unused("knowledge.reserveQuestionQuota"),
		releaseQuestionQuota: unused("knowledge.releaseQuestionQuota"),
		countQuestionQuota: unused("knowledge.countQuestionQuota"),
	},
	auditLogs: {
		insert: async (auditLog: AuditLog) => void state.auditLogs.push({ ...auditLog }),
		listByTenant: unused("auditLogs.listByTenant"),
	},
	twoFactors: {
		find: async (userId: string) => state.twoFactors.find((factor) => factor.userId === userId) ?? null,
		save: unused("twoFactors.save"),
		consumeTimeStep: unused("twoFactors.consumeTimeStep"),
		reserveAttempt: unused("twoFactors.reserveAttempt"),
		clearFailures: unused("twoFactors.clearFailures"),
		delete: unused("twoFactors.delete"),
	},
	backupCodes: {
		replaceAll: unused("backupCodes.replaceAll"),
		consume: unused("backupCodes.consume"),
		countUnused: unused("backupCodes.countUnused"),
		deleteAll: unused("backupCodes.deleteAll"),
	},
	secondFactorChallenges: {
		insert: async (challenge: SecondFactorChallenge) => void state.challenges.push({ ...challenge }),
		findByTokenHash: unused("secondFactorChallenges.findByTokenHash"),
		deleteByTokenHash: unused("secondFactorChallenges.deleteByTokenHash"),
	},
	twoFactorPolicies: {
		find: async (tenantId: string) => state.policies.find((policy) => policy.tenantId === tenantId) ?? null,
		save: unused("twoFactorPolicies.save"),
	},
	tenantSsoConfigurations: {
		find: async (tenantId: string) => state.configurations.find((configuration) => configuration.tenantId === tenantId) ?? null,
		findByEmailDomain: async (emailDomain: string) => state.configurations.find((configuration) => configuration.emailDomain === emailDomain) ?? null,
		save: async (configuration: TenantSsoConfiguration) =>
			upsertBy(state.configurations, configuration, (candidate) => candidate.tenantId === configuration.tenantId),
	},
	ssoTransactions: {
		insert: async (transaction: SsoTransaction) => void state.transactions.push({ ...transaction }),
		findByStateHash: async (stateHash: string) => state.transactions.find((transaction) => transaction.stateHash === stateHash) ?? null,
		deleteExpired: async (now: string) => {
			for (let index = state.transactions.length - 1; index >= 0; index--) if (state.transactions[index].expiresAt <= now) state.transactions.splice(index, 1);
		},
		markUsed: async (id: string, usedAt: string) => {
			const transaction = state.transactions.find((candidate) => candidate.id === id);
			if (!transaction || transaction.usedAt !== null) return false;
			transaction.usedAt = usedAt;
			return true;
		},
	},
});
