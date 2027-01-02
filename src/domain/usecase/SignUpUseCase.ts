import type { Role } from "../entity/Role";
import type { SignUpRequest } from "../entity/SignUpRequest";
import type { Tenant } from "../entity/Tenant";
import type { User } from "../entity/User";
import { hashPassword } from "../password/passwordHash";
import { createSecretToken, hashSecretToken } from "../password/secretToken";
import { isAcceptablePassword } from "../policy/passwordPolicy";
import {
	currentTermsVersion,
	maximumSignUpRequestsPerClientPerDay,
	maximumSignUpRequestsPerEmailPerDay,
	signUpConfirmationExpiresAt,
	signUpConfirmationState,
	signUpRateWindowMilliseconds,
} from "../policy/signUpPolicy";
import { recordAuditLog, requireSuperAdmin } from "./accessControl";
import type { Clock } from "./adapter-interface/Clock";
import type { MailMessage, MailSender } from "./adapter-interface/MailSender";
import type { SignUpRepositories } from "./adapter-interface/SignUpRepositories";
import type { CurrentUser } from "./CurrentUser";
import { DomainError } from "./DomainError";
import { type Input, requireEmail, requireText } from "./input";
import type { SignUpConfirmationResponse, SignUpSettingsResponse } from "./output";

export type SignUpMailSettings = { mailSender: MailSender; sender: string; publicBaseUrl: string };

const subject = "[MVP-knowledge-hub] 申込みの確認";

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);

const mailFor = (settings: SignUpMailSettings, to: string, lines: string[]): MailMessage => {
	const text = lines.join("\n");
	return { to, from: settings.sender, subject, text, html: `<pre>${escapeHtml(text)}</pre>` };
};

const confirmationMail = (settings: SignUpMailSettings, to: string, token: string) =>
	mailFor(settings, to, [
		"MVP-knowledge-hub への申込みを受け付けました。",
		"次の URL を開くと、テナントと管理者（Owner）を作成します。",
		`${settings.publicBaseUrl.replace(/\/$/, "")}/sign-up/confirm/${token}`,
		"この URL は 24 時間で切れ、1 回だけ使えます。",
		"心当たりがない場合は、このメールを無視してください。",
	]);

const registeredMail = (settings: SignUpMailSettings, to: string) =>
	mailFor(settings, to, ["このメールアドレスは既に登録されています。", "心当たりがない場合は、このメールを無視してください。"]);

export class SignUpUseCase {
	constructor(
		private readonly repositories: SignUpRepositories,
		private readonly clock: Clock,
		private readonly mail: SignUpMailSettings | null,
	) {}

	async request(input: Input, clientKey: string | null): Promise<void> {
		if (!(await this.repositories.settings.isOpen())) throw new DomainError("sign_up_closed");
		const companyName = requireText(input.companyName);
		const name = requireText(input.name);
		const email = requireEmail(input.email);
		const password = typeof input.password === "string" ? input.password : "";
		if (input.consent !== true || input.termsVersion !== currentTermsVersion || !isAcceptablePassword(password)) throw new DomainError("invalid_input");
		if (!this.mail) throw new Error("sign-up mail is not configured");
		const mail = this.mail;
		const passwordHash = await hashPassword(password);
		const now = this.clock.now();
		const registered = (await this.repositories.users.findByEmail(email)) !== null;
		if (await this.recordAttemptAndCheckLimit(email, clientKey, now)) return;
		if (registered) {
			await mail.mailSender.send(registeredMail(mail, email));
			return;
		}
		const token = createSecretToken();
		const request: SignUpRequest = {
			id: crypto.randomUUID(),
			companyName,
			name,
			email,
			passwordHash,
			tokenHash: await hashSecretToken(token),
			termsVersion: currentTermsVersion,
			consentedAt: now.toISOString(),
			expiresAt: signUpConfirmationExpiresAt(now).toISOString(),
			usedAt: null,
			tenantId: null,
			createdAt: now.toISOString(),
		};
		await this.repositories.signUps.insert(request);
		try {
			await mail.mailSender.send(confirmationMail(mail, email, token));
		} catch (error) {
			await this.repositories.signUps.delete(request.id);
			throw error;
		}
	}

	async confirm(token: string): Promise<SignUpConfirmationResponse> {
		const request = await this.repositories.signUps.findByTokenHash(await hashSecretToken(token));
		if (!request) throw new DomainError("sign_up_not_found");
		const now = this.clock.now();
		const state = signUpConfirmationState(request, now);
		const passwordHash = request.passwordHash;
		if (state === "used" || passwordHash === null) throw new DomainError("sign_up_used");
		if (state === "expired") throw new DomainError("sign_up_expired");
		if (await this.repositories.users.findByEmail(request.email)) throw new DomainError("email_taken");
		const createdAt = now.toISOString();
		const tenantId = crypto.randomUUID();
		const tenant: Tenant = {
			id: tenantId,
			slug: `tenant-${crypto.randomUUID()}`,
			name: request.companyName,
			websiteUrl: null,
			status: "active",
			notificationEmail: null,
			createdAt,
		};
		const ownerRole: Role = { id: crypto.randomUUID(), tenantId, name: "Owner", isOwner: true, createdAt };
		const owner: User = {
			id: crypto.randomUUID(),
			tenantId,
			name: request.name,
			email: request.email,
			passwordHash,
			isSuperAdmin: false,
			status: "active",
			consentedAt: request.consentedAt,
			createdAt,
		};
		const completed = await this.repositories.signUps.complete({
			requestId: request.id,
			usedAt: createdAt,
			tenant,
			ownerRole,
			owner,
			auditLog: {
				id: crypto.randomUUID(),
				tenantId,
				actorUserId: owner.id,
				action: "tenant.created",
				targetType: "tenant",
				targetId: tenantId,
				targetLabel: tenant.name,
				createdAt,
			},
		});
		if (!completed) throw new DomainError("sign_up_used");
		return { tenant: { id: tenantId, slug: tenant.slug, name: tenant.name }, user: { id: owner.id, email: owner.email } };
	}

	async getSettings(current: CurrentUser): Promise<SignUpSettingsResponse> {
		requireSuperAdmin(current);
		return { isOpen: await this.repositories.settings.isOpen() };
	}

	async updateSettings(current: CurrentUser, input: Input): Promise<SignUpSettingsResponse> {
		requireSuperAdmin(current);
		if (typeof input.isOpen !== "boolean") throw new DomainError("invalid_input");
		const wasOpen = await this.repositories.settings.isOpen();
		const now = this.clock.now();
		await this.repositories.settings.setOpen(input.isOpen, now.toISOString());
		if (wasOpen !== input.isOpen) {
			await recordAuditLog(
				this.repositories.auditLogs,
				{
					tenantId: null,
					actorUserId: current.user.id,
					action: input.isOpen ? "sign_up.opened" : "sign_up.closed",
					targetType: "sign_up_setting",
					targetId: "default",
					targetLabel: "sign-up",
				},
				this.clock,
			);
		}
		return { isOpen: input.isOpen };
	}

	private async recordAttemptAndCheckLimit(email: string, clientKey: string | null, now: Date): Promise<boolean> {
		const since = new Date(now.getTime() - signUpRateWindowMilliseconds).toISOString();
		const keys = [{ value: `email:${email}`, maximum: maximumSignUpRequestsPerEmailPerDay }];
		if (clientKey !== null) keys.push({ value: `client:${clientKey}`, maximum: maximumSignUpRequestsPerClientPerDay });
		let limited = false;
		for (const key of keys) {
			const keyHash = await hashSecretToken(key.value);
			if ((await this.repositories.attempts.countSince(keyHash, since)) >= key.maximum) limited = true;
			await this.repositories.attempts.insert({ id: crypto.randomUUID(), keyHash, createdAt: now.toISOString() });
		}
		return limited;
	}
}
