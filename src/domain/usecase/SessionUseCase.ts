import type { User } from "../entity/User";
import { verifyPassword } from "../password/passwordHash";
import { createSecretToken, hashSecretToken } from "../password/secretToken";
import { expandOrganizationIds } from "../policy/organizationPolicy";
import { actorPermissions } from "../policy/permissionPolicy";
import type { Clock } from "./adapter-interface/Clock";
import type { Repositories } from "./adapter-interface/Repositories";
import { unavailableSecretCipher } from "./adapter-interface/SecretCipher";
import type { CurrentUser } from "./CurrentUser";
import { DomainError } from "./DomainError";
import type { Input } from "./input";
import type { MeResponse } from "./output";
import { TwoFactorUseCase } from "./TwoFactorUseCase";

export const sessionLifetimeSeconds = 12 * 60 * 60;
export const maximumPasswordLoginFailures = 5;
export const passwordLoginLockSeconds = 900;

export class SessionUseCase {
	constructor(
		private readonly repositories: Repositories,
		private readonly clock: Clock,
	) {}

	async create(
		input: Input,
	): Promise<
		{ kind: "session"; token: string; current: CurrentUser } | { kind: "second_factor_required"; challengeToken: string; challengeExpiresAt: string }
	> {
		const email = typeof input.email === "string" ? input.email.trim().toLowerCase() : "";
		const password = typeof input.password === "string" ? input.password : "";
		const now = this.clock.now();
		const lockedUntil = new Date(now.getTime() + passwordLoginLockSeconds * 1000).toISOString();
		const attempts = this.repositories.passwordLoginAttempts;
		if (!attempts) throw new Error("password login attempt repository is not configured");
		const reservation = await attempts.reserveAttempt(email, now.toISOString(), maximumPasswordLoginFailures, lockedUntil);
		if (reservation.outcome === "locked") throw new DomainError("password_login_locked", [], { lockedUntil: reservation.lockedUntil });
		const user = await this.repositories.users.findByEmail(email);
		if (!user?.passwordHash || !(await verifyPassword(password, user.passwordHash))) throw new DomainError("invalid_credentials");
		await attempts.clearFailures(email);
		const current = await this.currentUserOf(user.id);
		if (!current) throw new DomainError("invalid_credentials");
		const twoFactors = this.repositories.twoFactors;
		if (!twoFactors) throw new Error("two-factor repositories are not configured");
		const factor = await twoFactors.find(user.id);
		if (factor?.enabledAt) {
			return {
				kind: "second_factor_required",
				...(await new TwoFactorUseCase(this.repositories, unavailableSecretCipher, this.clock).createSecondFactorChallenge(user)),
			};
		}
		return { kind: "session", token: await this.open(user), current };
	}

	async open(user: User) {
		const token = createSecretToken();
		const now = this.clock.now();
		await this.repositories.sessions.insert({
			id: crypto.randomUUID(),
			userId: user.id,
			tokenHash: await hashSecretToken(token),
			expiresAt: new Date(now.getTime() + sessionLifetimeSeconds * 1000).toISOString(),
			createdAt: now.toISOString(),
		});
		return token;
	}

	async delete(token: string) {
		await this.repositories.sessions.deleteByTokenHash(await hashSecretToken(token));
	}

	async resolve(token: string): Promise<CurrentUser | null> {
		const session = await this.repositories.sessions.findByTokenHash(await hashSecretToken(token));
		if (!session || Date.parse(session.expiresAt) <= this.clock.now().getTime()) return null;
		return this.currentUserOf(session.userId);
	}

	async currentUserOf(userId: string): Promise<CurrentUser | null> {
		const user = await this.repositories.users.findById(userId);
		if (user?.status !== "active") return null;
		const tenant = user.tenantId ? await this.repositories.tenants.findByIdOrSlug(user.tenantId) : null;
		if (tenant?.status === "suspended") return null;
		const roles = await this.repositories.roles.listByIds(user.roleIds);
		const organizations = tenant ? await this.repositories.organizations.listByTenant(tenant.id) : [];
		return {
			user,
			tenant,
			actor: {
				userId: user.id,
				tenantId: user.tenantId,
				isSuperAdmin: user.isSuperAdmin,
				viewableOrganizationIds: expandOrganizationIds(user.viewableOrganizationIds, organizations),
				roles: roles.map((role) => ({ id: role.id, isOwner: role.isOwner, permissions: role.permissions })),
			},
		};
	}
}

export const toMeResponse = ({ user, actor, tenant }: CurrentUser): MeResponse => ({
	id: user.id,
	name: user.name,
	email: user.email,
	isSuperAdmin: user.isSuperAdmin,
	isOwner: actor.roles.some((role) => role.isOwner),
	tenant: tenant ? { id: tenant.id, slug: tenant.slug, name: tenant.name } : null,
	permissions: actorPermissions(actor),
	viewableOrganizationIds: actor.viewableOrganizationIds,
});
