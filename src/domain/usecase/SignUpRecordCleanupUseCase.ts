import { signUpRateWindowMilliseconds } from "../policy/signUpPolicy";
import type { Clock } from "./adapter-interface/Clock";
import type { SignUpRepositories } from "./adapter-interface/SignUpRepositories";

export class SignUpRecordCleanupUseCase {
	constructor(
		private readonly repositories: Pick<SignUpRepositories, "signUps" | "attempts">,
		private readonly clock: Clock,
	) {}

	async cleanup(): Promise<void> {
		const currentTime = this.clock.now();
		const now = currentTime.toISOString();
		const since = new Date(currentTime.getTime() - signUpRateWindowMilliseconds).toISOString();
		await this.repositories.signUps.deleteExpiredUnconfirmed(now);
		await this.repositories.attempts.deleteCreatedBefore(since);
	}
}
