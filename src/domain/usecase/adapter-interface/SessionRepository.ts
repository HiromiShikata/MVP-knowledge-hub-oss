import type { Session } from "../../entity/Session";

export interface SessionRepository {
	findByTokenHash(tokenHash: string): Promise<Session | null>;
	insert(session: Session): Promise<void>;
	deleteByTokenHash(tokenHash: string): Promise<void>;
	deleteByUser(userId: string): Promise<void>;
}
