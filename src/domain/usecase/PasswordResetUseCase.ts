import type { PasswordReset } from "../entity/PasswordReset";
import { hashPassword } from "../password/passwordHash";
import { createSecretToken, hashSecretToken } from "../password/secretToken";
import { isAcceptablePassword } from "../policy/passwordPolicy";
import { isPasswordResetRequestAllowed, passwordResetExpiresAt, passwordResetLifetimeMilliseconds, passwordResetState } from "../policy/passwordResetPolicy";
import type { AuditLogRepository } from "./adapter-interface/AuditLogRepository";
import type { Clock } from "./adapter-interface/Clock";
import type { MailSender } from "./adapter-interface/MailSender";
import type { PasswordResetRepository } from "./adapter-interface/PasswordResetRepository";
import type { SessionRepository } from "./adapter-interface/SessionRepository";
import type { TenantRepository } from "./adapter-interface/TenantRepository";
import type { UserRepository } from "./adapter-interface/UserRepository";
import { DomainError } from "./DomainError";
import type { Input } from "./input";

export type PasswordResetDependencies = {
	users: Pick<UserRepository, "findById" | "findByEmail" | "update">;
	tenants: Pick<TenantRepository, "findByIdOrSlug">;
	sessions: Pick<SessionRepository, "deleteByUser">;
	auditLogs: Pick<AuditLogRepository, "insert">;
	passwordResets: PasswordResetRepository;
};

export type PasswordResetSettings = { appOrigin: string; sender: string };

export class PasswordResetUseCase {
	constructor(
		private readonly repositories: PasswordResetDependencies,
		private readonly mailSender: MailSender,
		private readonly clock: Clock,
		private readonly settings: PasswordResetSettings,
	) {}

	async request(email: string): Promise<void> {
		if (this.settings.appOrigin === "" || this.settings.sender === "") throw new Error("password reset mail settings are missing");
		const user = await this.repositories.users.findByEmail(email);
		if (user?.status !== "active" || !user.passwordHash || user.tenantId === null) return;
		const tenant = await this.repositories.tenants.findByIdOrSlug(user.tenantId);
		if (!tenant || tenant.status === "suspended") return;
		const now = this.clock.now();
		const nowIso = now.toISOString();
		const sinceIso = new Date(now.getTime() - passwordResetLifetimeMilliseconds).toISOString();
		const recentRequestCount = await this.repositories.passwordResets.countCreatedSince(user.id, sinceIso);
		if (!isPasswordResetRequestAllowed(recentRequestCount)) return;
		const token = createSecretToken();
		const reset: PasswordReset = {
			id: crypto.randomUUID(),
			tenantId: tenant.id,
			userId: user.id,
			tokenHash: await hashSecretToken(token),
			expiresAt: passwordResetExpiresAt(now).toISOString(),
			usedAt: null,
			createdAt: nowIso,
		};
		await this.repositories.passwordResets.issue(reset, nowIso);
		const link = `${this.settings.appOrigin}/password-reset/${token}`;
		await this.mailSender.send({
			to: user.email,
			from: this.settings.sender,
			subject: "パスワードの再設定",
			text: `パスワードを再設定するには、次の URL を 1 時間以内に開いてください。\n\n${link}\n\nこの URL は 1 回だけ使えます。心当たりがなければ、このメールは無視してください。`,
			html: `<p>パスワードを再設定するには、次の URL を 1 時間以内に開いてください。</p><p><a href="${link}">${link}</a></p><p>この URL は 1 回だけ使えます。心当たりがなければ、このメールは無視してください。</p>`,
		});
		await this.recordAudit(tenant.id, user.id, "password_reset.requested", user.name, nowIso);
	}

	async complete(token: string, input: Input): Promise<void> {
		const password = typeof input.password === "string" ? input.password : "";
		if (!isAcceptablePassword(password)) throw new DomainError("invalid_input");
		const reset = await this.repositories.passwordResets.findByTokenHash(await hashSecretToken(token));
		if (!reset) throw new DomainError("password_reset_not_found");
		const now = this.clock.now();
		const nowIso = now.toISOString();
		const state = passwordResetState(reset, now);
		if (state === "used") throw new DomainError("password_reset_used");
		if (state === "expired") throw new DomainError("password_reset_expired");
		const user = await this.repositories.users.findById(reset.userId);
		if (user?.status !== "active" || user.tenantId !== reset.tenantId) throw new DomainError("password_reset_not_found");
		const passwordHash = await hashPassword(password);
		if (!(await this.repositories.passwordResets.consume(reset.id, nowIso, nowIso))) throw new DomainError("password_reset_used");
		await this.repositories.users.update({ ...user, passwordHash });
		await this.repositories.sessions.deleteByUser(user.id);
		await this.repositories.passwordResets.markAllUnusedByUser(user.id, nowIso);
		await this.recordAudit(reset.tenantId, user.id, "password_reset.completed", user.name, nowIso);
	}

	private async recordAudit(
		tenantId: string,
		userId: string,
		action: "password_reset.requested" | "password_reset.completed",
		userName: string,
		createdAt: string,
	) {
		await this.repositories.auditLogs.insert({
			id: crypto.randomUUID(),
			tenantId,
			actorUserId: userId,
			action,
			targetType: "user",
			targetId: userId,
			targetLabel: userName,
			createdAt,
		});
	}
}
