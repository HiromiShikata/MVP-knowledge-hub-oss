import { ErrorNotificationDigestUseCase } from "../../../domain/usecase/ErrorNotificationDigestUseCase";
import type { ScheduledJob } from "../../../domain/usecase/ScheduledJobUseCase";
import { TenantDataDeletionUseCase } from "../../../domain/usecase/TenantDataDeletionUseCase";
import { createErrorNotificationDependencies, type MailEnvironment } from "../../mail/reportUnexpectedError";
import { D1TenantDataRepository } from "../../repository/D1TenantDataRepository";

export const createScheduledJobs = (environment: MailEnvironment): ScheduledJob[] => [
	{
		name: "error-notification-digest",
		run: async (_repositories, clock) => {
			const { repository, mailSender, settings } = createErrorNotificationDependencies(environment);
			await new ErrorNotificationDigestUseCase(repository, mailSender, clock, settings).sendPending();
		},
	},
	{
		name: "tenant-data-deletion",
		run: async (_repositories, clock) => {
			const { mailSender, settings } = createErrorNotificationDependencies(environment);
			await new TenantDataDeletionUseCase(new D1TenantDataRepository(environment.DB), clock, mailSender, settings).deleteExpiredTenants();
		},
	},
];
