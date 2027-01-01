import type { Tenant } from "../entity/Tenant";
import type { UserTwoFactor } from "../entity/UserTwoFactor";
import { generateBackupCodes, hashBackupCode } from "../password/backupCode";
import { verifyPassword } from "../password/passwordHash";
import { createSecretToken, hashSecretToken } from "../password/secretToken";
import { generateTotpSecret, matchTotp } from "../password/totp";
import type { Clock } from "./adapter-interface/Clock";
import type { Repositories } from "./adapter-interface/Repositories";
import type { SecondFactorChallengeRepository } from "./adapter-interface/SecondFactorChallengeRepository";
import type { SecretCipher } from "./adapter-interface/SecretCipher";
import type { TenantTwoFactorPolicyRepository } from "./adapter-interface/TenantTwoFactorPolicyRepository";
import type { UserBackupCodeRepository } from "./adapter-interface/UserBackupCodeRepository";
import type { UserTwoFactorRepository } from "./adapter-interface/UserTwoFactorRepository";
import type { CurrentUser } from "./CurrentUser";
import { DomainError } from "./DomainError";
import type { Input } from "./input";

export const secondFactorChallengeLifetimeSeconds = 300;
export const maximumSecondFactorFailures = 5;
export const secondFactorLockSeconds = 900;
export const twoFactorIssuer = "knowledge-hub";

export type TwoFactorStore = {
	twoFactors: UserTwoFactorRepository;
	backupCodes: UserBackupCodeRepository;
	secondFactorChallenges: SecondFactorChallengeRepository;
	twoFactorPolicies: TenantTwoFactorPolicyRepository;
};

export const twoFactorStoreOf = (repositories: Repositories): TwoFactorStore => {
	const { twoFactors, backupCodes, secondFactorChallenges, twoFactorPolicies } = repositories;
	if (!twoFactors || !backupCodes || !secondFactorChallenges || !twoFactorPolicies) throw new Error("two-factor repositories are not configured");
	return { twoFactors, backupCodes, secondFactorChallenges, twoFactorPolicies };
};

export class TwoFactorUseCase {
	private readonly store: TwoFactorStore;
	constructor(
		private readonly repositories: Repositories,
		private readonly secretCipher: SecretCipher,
		private readonly clock: Clock,
	) {
		this.store = twoFactorStoreOf(repositories);
	}
	private record(
		current: CurrentUser,
		action: "two_factor.enrollment_started" | "two_factor.enabled" | "two_factor.disabled" | "two_factor.reset" | "two_factor_policy.updated",
		targetId: string,
		label: string,
	) {
		return this.repositories.auditLogs.insert({
			id: crypto.randomUUID(),
			tenantId: current.tenant?.id ?? null,
			actorUserId: current.user.id,
			action,
			targetType: "user",
			targetId,
			targetLabel: label,
			createdAt: this.clock.now().toISOString(),
		});
	}
	async status(current: CurrentUser, tenant: Tenant | null) {
		const factor = await this.store.twoFactors.find(current.user.id);
		const policy = tenant ? await this.store.twoFactorPolicies.find(tenant.id) : null;
		return {
			enabled: factor?.enabledAt !== null && factor?.enabledAt !== undefined,
			setupRequired: Boolean(policy?.required && !factor?.enabledAt),
			remainingBackupCodeCount: await this.store.backupCodes.countUnused(current.user.id),
		};
	}
	async beginEnrollment(current: CurrentUser) {
		const existing = await this.store.twoFactors.find(current.user.id);
		if (existing?.enabledAt) throw new DomainError("two_factor_already_enabled");
		const secret = generateTotpSecret();
		await this.store.twoFactors.save({
			userId: current.user.id,
			secretCiphertext: existing?.secretCiphertext ?? null,
			pendingSecretCiphertext: await this.secretCipher.encrypt(secret),
			enabledAt: existing?.enabledAt ?? null,
			lastTimeStep: existing?.lastTimeStep ?? null,
			failedAttemptCount: existing?.failedAttemptCount ?? 0,
			lockedUntil: existing?.lockedUntil ?? null,
		});
		await this.record(current, "two_factor.enrollment_started", current.user.id, current.user.name);
		return {
			secret,
			otpauthUri: `otpauth://totp/${twoFactorIssuer}:${encodeURIComponent(current.user.email)}?secret=${secret}&issuer=${twoFactorIssuer}&algorithm=SHA1&digits=6&period=30`,
		};
	}
	async confirmEnrollment(current: CurrentUser, input: Input) {
		const existing = await this.store.twoFactors.find(current.user.id);
		if (existing?.enabledAt) throw new DomainError("two_factor_already_enabled");
		if (!existing?.pendingSecretCiphertext) throw new DomainError("two_factor_enrollment_missing");
		if (typeof input.code !== "string") throw new DomainError("invalid_input");
		await this.reserveSecondFactorAttempt(current.user.id);
		const secret = await this.secretCipher.decrypt(existing.pendingSecretCiphertext);
		const matched = await matchTotp(secret, input.code, this.clock.now());
		if (matched === null || !(await this.store.twoFactors.consumeTimeStep(current.user.id, matched))) throw new DomainError("invalid_second_factor_code");
		const codes = generateBackupCodes();
		const now = this.clock.now().toISOString();
		await this.store.twoFactors.save({
			...existing,
			secretCiphertext: existing.pendingSecretCiphertext,
			pendingSecretCiphertext: null,
			enabledAt: now,
			lastTimeStep: matched,
			failedAttemptCount: 0,
			lockedUntil: null,
		});
		await this.store.backupCodes.replaceAll(current.user.id, await Promise.all(codes.map(hashBackupCode)), now);
		await this.record(current, "two_factor.enabled", current.user.id, current.user.name);
		return { backupCodes: codes };
	}
	async createSecondFactorChallenge(user: { id: string }) {
		const token = createSecretToken();
		const now = this.clock.now();
		await this.store.secondFactorChallenges.insert({
			id: crypto.randomUUID(),
			userId: user.id,
			tokenHash: await hashSecretToken(token),
			expiresAt: new Date(now.getTime() + secondFactorChallengeLifetimeSeconds * 1000).toISOString(),
			createdAt: now.toISOString(),
		});
		return { challengeToken: token, challengeExpiresAt: new Date(now.getTime() + secondFactorChallengeLifetimeSeconds * 1000).toISOString() };
	}
	private async reserveSecondFactorAttempt(userId: string) {
		const now = this.clock.now();
		const lockedUntil = new Date(now.getTime() + secondFactorLockSeconds * 1000).toISOString();
		const reservation = await this.store.twoFactors.reserveAttempt(userId, now.toISOString(), maximumSecondFactorFailures, lockedUntil);
		if (reservation.outcome === "locked") throw new DomainError("second_factor_locked", [], { lockedUntil: reservation.lockedUntil });
		if (reservation.outcome === "no_factor") throw new DomainError("invalid_second_factor_code");
	}
	private async verifyCode(userId: string, code: string, factor: UserTwoFactor) {
		await this.reserveSecondFactorAttempt(userId);
		const now = this.clock.now();
		if (factor.secretCiphertext) {
			const step = await matchTotp(await this.secretCipher.decrypt(factor.secretCiphertext), code, now);
			if (step !== null && (await this.store.twoFactors.consumeTimeStep(userId, step))) return true;
		}
		if (await this.store.backupCodes.consume(userId, await hashBackupCode(code), now.toISOString())) return true;
		throw new DomainError("invalid_second_factor_code");
	}
	async completeSecondFactorLogin(input: Input) {
		if (typeof input.challengeToken !== "string" || typeof input.code !== "string") throw new DomainError("second_factor_challenge_invalid");
		const hash = await hashSecretToken(input.challengeToken);
		const challenge = await this.store.secondFactorChallenges.findByTokenHash(hash);
		if (!challenge || Date.parse(challenge.expiresAt) <= this.clock.now().getTime()) throw new DomainError("second_factor_challenge_invalid");
		const factor = await this.store.twoFactors.find(challenge.userId);
		if (!factor?.enabledAt) throw new DomainError("invalid_second_factor_code");
		await this.verifyCode(challenge.userId, input.code, factor);
		await this.store.secondFactorChallenges.deleteByTokenHash(hash);
		await this.store.twoFactors.clearFailures(challenge.userId);
		return { userId: challenge.userId };
	}
	async disable(current: CurrentUser, input: Input) {
		const factor = await this.store.twoFactors.find(current.user.id);
		if (!factor?.enabledAt) throw new DomainError("two_factor_not_enabled");
		if (typeof input.password !== "string" && typeof input.code !== "string") throw new DomainError("invalid_input");
		if (typeof input.password === "string") {
			if (!current.user.passwordHash || !(await verifyPassword(input.password, current.user.passwordHash))) throw new DomainError("invalid_credentials");
		} else await this.verifyCode(current.user.id, input.code as string, factor);
		await this.store.twoFactors.delete(current.user.id);
		await this.store.backupCodes.deleteAll(current.user.id);
		await this.repositories.sessions.deleteByUser(current.user.id);
		await this.record(current, "two_factor.disabled", current.user.id, current.user.name);
	}
	async resetByOwner(current: CurrentUser, tenant: Tenant, targetUserId: string) {
		if (current.actor.tenantId !== tenant.id || !current.actor.roles.some((role) => role.isOwner)) throw new DomainError("forbidden");
		const target = await this.repositories.users.findById(targetUserId);
		if (!target || target.tenantId !== tenant.id) throw new DomainError("not_found");
		await this.store.twoFactors.delete(targetUserId);
		await this.store.backupCodes.deleteAll(targetUserId);
		await this.repositories.sessions.deleteByUser(targetUserId);
		await this.record(current, "two_factor.reset", targetUserId, target.name);
	}
	async getPolicy(_current: CurrentUser, tenant: Tenant) {
		return { required: Boolean((await this.store.twoFactorPolicies.find(tenant.id))?.required) };
	}
	async updatePolicy(current: CurrentUser, tenant: Tenant, input: Input) {
		if (current.actor.tenantId !== tenant.id || !current.actor.roles.some((role) => role.isOwner)) throw new DomainError("forbidden");
		if (typeof input.required !== "boolean") throw new DomainError("invalid_input");
		if (input.required) await this.secretCipher.decrypt(await this.secretCipher.encrypt("policy-check"));
		await this.store.twoFactorPolicies.save({ tenantId: tenant.id, required: input.required });
		await this.record(current, "two_factor_policy.updated", tenant.id, tenant.name);
		return { required: input.required };
	}
	async requireSetupCompleted(current: CurrentUser, tenant: Tenant | null) {
		if ((await this.status(current, tenant)).setupRequired) throw new DomainError("two_factor_setup_required");
	}
}
