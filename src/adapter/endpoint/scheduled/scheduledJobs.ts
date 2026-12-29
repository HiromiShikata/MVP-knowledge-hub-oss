import { ErrorNotificationDigestUseCase } from "../../../domain/usecase/ErrorNotificationDigestUseCase";
import type { ScheduledJob } from "../../../domain/usecase/ScheduledJobUseCase";
import { createErrorNotificationDependencies, type MailEnvironment } from "../../mail/reportUnexpectedError";

export const createScheduledJobs = (environment: MailEnvironment): ScheduledJob[] => [
	{
		name: "error-notification-digest",
		run: async (_repositories, clock) => {
			const { repository, mailSender, settings } = createErrorNotificationDependencies(environment);
			await new ErrorNotificationDigestUseCase(repository, mailSender, clock, settings).sendPending();
		},
	},
];
