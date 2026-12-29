import { describe, expect, it } from "vitest";
import type { AccountInvitation } from "../entity/AccountInvitation";
import type { Organization } from "../entity/Organization";
import type { Tenant } from "../entity/Tenant";
import { hashSecretToken } from "../password/secretToken";
import { AccountInvitationUseCase, prepareInvitation } from "./AccountInvitationUseCase";
import type { Clock } from "./adapter-interface/Clock";
import type { KnowledgeRepository } from "./adapter-interface/KnowledgeRepository";
import type { Repositories } from "./adapter-interface/Repositories";
import type { RoleWithPermissions } from "./adapter-interface/RoleRepository";
import type { UserWithAssignments } from "./adapter-interface/UserRepository";

const invitation: AccountInvitation = {
	id: "invitation-1",
	tenantId: "tenant-1",
	userId: "user-1",
	tokenHash: "",
	issuedByUserId: "owner-1",
	expiresAt: "2099-01-01T00:00:00.000Z",
	usedAt: null,
	createdAt: "2026-12-28T00:00:00.000Z",
};

const invitedUser: UserWithAssignments = {
	id: "user-1",
	tenantId: "tenant-1",
	name: "Invited user",
	email: "invited@example.com",
	passwordHash: null,
	isSuperAdmin: false,
	status: "invited",
	consentedAt: null,
	createdAt: "2026-12-28T00:00:00.000Z",
	roleIds: [],
	organizationIds: [],
	viewableOrganizationIds: [],
};

const fixedClock: Clock = { now: () => new Date("2026-12-28T12:34:56.000Z") };

const tenant: Tenant = {
	id: "tenant-1",
	slug: "tenant-1",
	name: "Example tenant",
	websiteUrl: null,
	status: "active",
	notificationEmail: null,
	createdAt: "2026-12-28T00:00:00.000Z",
};

const auditLogs: { createdAt: string }[] = [];

const createRepositories = async (
	update: (user: UserWithAssignments) => Promise<void>,
): Promise<{ repositories: Repositories; state: { invitation: AccountInvitation; user: UserWithAssignments } }> => {
	const state = { invitation: { ...invitation, tokenHash: await hashSecretToken("invitation-token") }, user: { ...invitedUser } };
	const roles: RoleWithPermissions[] = [];
	const organizations: Organization[] = [];
	const repositories: Repositories = {
		tenants: {
			findByIdOrSlug: async () => tenant,
			listWithMembership: async () => [],
			insert: async () => {},
			update: async () => {},
		},
		users: {
			findById: async () => state.user,
			findByEmail: async () => null,
			listByTenant: async () => [],
			listAll: async () => [],
			insert: async () => {},
			update,
			replaceAssignments: async () => {},
			saveImport: async () => {},
		},
		roles: {
			findById: async () => null,
			listByTenant: async () => [],
			listByIds: async () => roles,
			insert: async () => {},
			update: async () => {},
		},
		organizations: {
			listByTenant: async () => organizations,
			save: async () => {},
			delete: async () => {},
		},
		sessions: {
			findByTokenHash: async () => null,
			insert: async () => {},
			deleteByTokenHash: async () => {},
			deleteByUser: async () => {},
		},
		invitations: {
			findByTokenHash: async () => state.invitation,
			insert: async () => {},
			markUsed: async (_id, usedAt) => {
				state.invitation.usedAt = usedAt;
				return true;
			},
			markAllUsedByUser: async () => {},
		},
		auditLogs: { insert: async (log) => void auditLogs.push(log), listByTenant: async () => ({ items: [], total: 0 }) },
		knowledge: {} as KnowledgeRepository,
	};
	return { repositories, state };
};

describe("AccountInvitationUseCase.accept", () => {
	it("keeps the invitation unused and the user unchanged when updating the user fails", async () => {
		const { repositories, state } = await createRepositories(async () => {
			throw new Error("user update failed");
		});
		const originalUser = { ...state.user };

		await expect(
			new AccountInvitationUseCase(repositories, fixedClock).accept("invitation-token", { name: "Accepted user", password: "correct horse", consent: true }),
		).rejects.toThrow("user update failed");

		expect(state.invitation.usedAt).toBeNull();
		expect(state.user).toEqual(originalUser);
	});

	it("marks the invitation used and updates the user on success", async () => {
		const { repositories, state } = await createRepositories(async (user) => {
			state.user = user;
		});

		await new AccountInvitationUseCase(repositories, fixedClock).accept("invitation-token", {
			name: "Accepted user",
			password: "correct horse",
			consent: true,
		});

		expect(state.invitation.usedAt).not.toBeNull();
		expect(state.user).toMatchObject({ name: "Accepted user", status: "active" });
		expect(state.user.passwordHash).not.toBeNull();
		expect(state.user.consentedAt).not.toBeNull();
	});
});

describe("AccountInvitationUseCase.accept with a fixed clock", () => {
	it("stamps the audit log and the user consent with the time from the clock", async () => {
		const { repositories, state } = await createRepositories(async (user) => {
			state.user = user;
		});

		await new AccountInvitationUseCase(repositories, fixedClock).accept("invitation-token", {
			name: "Accepted user",
			password: "correct horse",
			consent: true,
		});

		expect(state.invitation.usedAt).toBe("2026-12-28T12:34:56.000Z");
		expect(state.user.consentedAt).toBe("2026-12-28T12:34:56.000Z");
		expect(auditLogs.at(-1)?.createdAt).toBe("2026-12-28T12:34:56.000Z");
	});
});

describe("prepareInvitation", () => {
	it("creates the invitation at the clock time and expires it seven days later", async () => {
		const { invitation, response } = await prepareInvitation("tenant-1", "user-1", "owner-1", fixedClock);

		expect(invitation.createdAt).toBe("2026-12-28T12:34:56.000Z");
		expect(invitation.expiresAt).toBe("2027-01-04T12:34:56.000Z");
		expect(response.expiresAt).toBe("2027-01-04T12:34:56.000Z");
	});
});
