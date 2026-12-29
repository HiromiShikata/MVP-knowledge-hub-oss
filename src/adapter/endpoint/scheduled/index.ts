import { ScheduledJobUseCase } from "../../../domain/usecase/ScheduledJobUseCase";
import { workerClock } from "../../clock/WorkerClock";
import { createD1Repositories } from "../../repository/createD1Repositories";
import type { ApiEnvironment } from "../rest/index";
import { scheduledJobs } from "./scheduledJobs";

export const handleScheduled = (environment: ApiEnvironment) =>
	new ScheduledJobUseCase(createD1Repositories(environment.DB), workerClock).runAll(scheduledJobs);
