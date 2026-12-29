import type { AccountInvitation } from "../entity/AccountInvitation";
import { hashPassword } from "../password/passwordHash";
import { createSecretToken, hashSecretToken } from "../password/secretToken";
import { invitationExpiresAt, invitationState } from "../policy/invitationPolicy";
import { isAcceptablePassword } from "../policy/passwordPolicy";
import { recordAuditLog } from "./accessControl";
import type { Clock } from "./adapter-interface/Clock";
import type { Repositories } from "./adapter-interface/Repositories";
import { DomainError } from "./DomainError";
import { type Input, requireText } from "./input";
import type { InvitationDetailResponse, InvitationResponse } from "./output";
import { SessionUseCase } from "./SessionUseCase";

export const prepareInvitation = async (tenantId: string, userId: string, issuedByUserId: string, clock: Clock) => {
	const token = createSecretToken();
	const createdAt = clock.now();
	const invitation: AccountInvitation = {
		id: crypto.randomUUID(),
		tenantId,
		userId,
		tokenHash: await hashSecretToken(token),
		issuedByUserId,
		expiresAt: invitationExpiresAt(createdAt).toISOString(),
		usedAt: null,
		createdAt: createdAt.toISOString(),
	};
	const response: InvitationResponse = { invitationPath: `/invitations/${token}`, expiresAt: invitation.expiresAt };
	return { invitation, response };
};

export class AccountInvitationUseCase {
	constructor(
		private readonly repositories: Repositories,
		private readonly clock: Clock,
	) {}

	async get(token: string): Promise<InvitationDetailResponse> {
		const { user, tenant } = await this.findUsable(token);
		return { tenantName: tenant.name, name: user.name, email: user.email };
	}

	async accept(token: string, input: Input) {
		const { invitation, user } = await this.findUsable(token);
		const name = requireText(input.name);
		const password = typeof input.password === "string" ? input.password : "";
		if (input.consent !== true || !isAcceptablePassword(password)) throw new DomainError("invalid_input");
		const passwordHash = await hashPassword(password);
		const now = this.clock.now().toISOString();
		const acceptedUser = { ...user, name, passwordHash, status: "active" as const, consentedAt: now };
		let accepted: boolean;
		if (this.repositories.invitations.accept) accepted = await this.repositories.invitations.accept(invitation.id, now, acceptedUser);
		else {
			await this.repositories.users.update(acceptedUser);
			try {
				accepted = await this.repositories.invitations.markUsed(invitation.id, now);
			} catch (error) {
				await this.repositories.users.update(user);
				throw error;
			}
			if (!accepted) await this.repositories.users.update(user);
		}
		if (!accepted) throw new DomainError("invitation_used");
		await recordAuditLog(
			this.repositories.auditLogs,
			{
				tenantId: invitation.tenantId,
				actorUserId: user.id,
				action: "invitation.accepted",
				targetType: "user",
				targetId: user.id,
				targetLabel: name,
			},
			this.clock,
		);
		const sessions = new SessionUseCase(this.repositories, this.clock);
		const sessionToken = await sessions.open(user);
		const current = await sessions.currentUserOf(user.id);
		if (!current) throw new DomainError("invalid_credentials");
		return { token: sessionToken, current };
	}

	private async findUsable(token: string) {
		const invitation = await this.repositories.invitations.findByTokenHash(await hashSecretToken(token));
		if (!invitation) throw new DomainError("invitation_not_found");
		const state = invitationState(invitation, this.clock.now());
		if (state !== "usable") throw new DomainError(state === "used" ? "invitation_used" : "invitation_expired");
		const user = await this.repositories.users.findById(invitation.userId);
		const tenant = await this.repositories.tenants.findByIdOrSlug(invitation.tenantId);
		if (user?.status !== "invited" || !tenant || tenant.status === "suspended") throw new DomainError("invitation_not_found");
		return { invitation, user, tenant };
	}
}
