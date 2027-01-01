import type { SecondFactorChallenge } from "../../entity/SecondFactorChallenge";
export interface SecondFactorChallengeRepository {
	insert(challenge: SecondFactorChallenge): Promise<void>;
	findByTokenHash(tokenHash: string): Promise<SecondFactorChallenge | null>;
	deleteByTokenHash(tokenHash: string): Promise<void>;
}
