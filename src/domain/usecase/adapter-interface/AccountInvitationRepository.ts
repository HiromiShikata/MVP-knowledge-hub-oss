import type { AccountInvitation } from "../../entity/AccountInvitation";
import type { User } from "../../entity/User";

export interface AccountInvitationRepository {
	findByTokenHash(tokenHash: string): Promise<AccountInvitation | null>;
	insert(invitation: AccountInvitation): Promise<void>;
	markUsed(id: string, usedAt: string): Promise<boolean>;
	accept?(id: string, usedAt: string, user: User): Promise<boolean>;
	markAllUsedByUser(userId: string, usedAt: string): Promise<void>;
}
