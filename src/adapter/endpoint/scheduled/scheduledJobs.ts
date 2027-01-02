import { isPaidAccessGateEnabled } from "../../../domain/policy/billingPolicy";
import { isContractEndEnabled } from "../../../domain/policy/tenantDataPolicy";
import { ErrorNotificationDigestUseCase } from "../../../domain/usecase/ErrorNotificationDigestUseCase";
import type { ScheduledJob } from "../../../domain/usecase/ScheduledJobUseCase";
import { SignUpRecordCleanupUseCase } from "../../../domain/usecase/SignUpRecordCleanupUseCase";
import { TenantDataDeletionUseCase } from "../../../domain/usecase/TenantDataDeletionUseCase";
import { createErrorNotificationDependencies, type MailEnvironment } from "../../mail/reportUnexpectedError";
import { createD1SignUpRepositories } from "../../repository/createD1SignUpRepositories";
import { D1TenantDataRepository } from "../../repository/D1TenantDataRepository";

export const createScheduledJobs = (environment: MailEnvironment & { CONTRACT_END_ENABLED?: string; PAID_ACCESS_GATE?: string }): ScheduledJob[] => [
	{
		name: "error-notification-digest",
		run: async (_repositories, clock) => {
			const { repository, mailSender, settings } = createErrorNotificationDependencies(environment);
			await new ErrorNotificationDigestUseCase(repository, mailSender, clock, settings).sendPending();
		},
	},
	{
		name: "sign-up-record-cleanup",
		run: async (_repositories, clock) => {
			await new SignUpRecordCleanupUseCase(createD1SignUpRepositories(environment.DB), clock).cleanup();
		},
	},
	{
		name: "tenant-data-deletion",
		run: async (_repositories, clock) => {
			if (!isContractEndEnabled(environment.CONTRACT_END_ENABLED) || !isPaidAccessGateEnabled(environment.PAID_ACCESS_GATE ?? null)) return;
			const { mailSender, settings } = createErrorNotificationDependencies(environment);
			await new TenantDataDeletionUseCase(new D1TenantDataRepository(environment.DB), clock, mailSender, settings).deleteExpiredTenants();
		},
	},
];
