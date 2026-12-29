import type { Clock } from "./adapter-interface/Clock";
import type { Repositories } from "./adapter-interface/Repositories";

export type ScheduledJob = {
	name: string;
	run: (repositories: Repositories, clock: Clock) => Promise<void>;
};

export class ScheduledJobUseCase {
	constructor(
		private readonly repositories: Repositories,
		private readonly clock: Clock,
	) {}

	async runAll(jobs: ScheduledJob[]): Promise<void> {
		const failures: { name: string; error: unknown }[] = [];
		for (const job of jobs) {
			try {
				await job.run(this.repositories, this.clock);
			} catch (error) {
				failures.push({ name: job.name, error });
			}
		}
		if (failures.length > 0) {
			throw new AggregateError(
				failures.map((failure) => failure.error),
				`scheduled jobs failed: ${failures.map((failure) => failure.name).join(", ")}`,
			);
		}
	}
}
