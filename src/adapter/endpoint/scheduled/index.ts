import type { ScheduledJob } from "../../../domain/usecase/ScheduledJobUseCase";
import { ScheduledJobUseCase } from "../../../domain/usecase/ScheduledJobUseCase";
import { workerClock } from "../../clock/WorkerClock";
import { reportUnexpectedError } from "../../mail/reportUnexpectedError";
import { createD1Repositories } from "../../repository/createD1Repositories";
import type { ApiEnvironment } from "../rest/index";
import { scheduledJobs } from "./scheduledJobs";

export const handleScheduled = async (environment: ApiEnvironment, jobs: ScheduledJob[] = scheduledJobs) => {
	try {
		await new ScheduledJobUseCase(createD1Repositories(environment.DB), workerClock).runAll(jobs);
	} catch (error) {
		await reportUnexpectedError(environment, "scheduled", error);
		throw error;
	}
};
