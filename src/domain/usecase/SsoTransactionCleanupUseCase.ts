import type { Clock } from "./adapter-interface/Clock";
import type { Repositories } from "./adapter-interface/Repositories";

export class SsoTransactionCleanupUseCase {
	constructor(
		private readonly repositories: Repositories,
		private readonly clock: Clock,
	) {}

	async deleteExpired() {
		const transactions = this.repositories.ssoTransactions;
		if (!transactions) throw new Error("SSO repositories are not configured");
		await transactions.deleteExpired(this.clock.now().toISOString());
	}
}
