import { ErrorNotificationUseCase } from "../../domain/usecase/ErrorNotificationUseCase";
import { workerClock } from "../clock/WorkerClock";
import { D1ErrorNotificationRepository } from "../repository/D1ErrorNotificationRepository";
import { CloudflareMailSender } from "./CloudflareMailSender";

export type MailEnvironment = { DB: D1Database; EMAIL?: SendEmail; MAIL_SENDER_ADDRESS?: string; OPERATOR_EMAIL_ADDRESS?: string };

export const createErrorNotificationDependencies = (environment: MailEnvironment) => {
	const recipient = environment.OPERATOR_EMAIL_ADDRESS?.trim();
	const sender = environment.MAIL_SENDER_ADDRESS?.trim();
	return {
		repository: new D1ErrorNotificationRepository(environment.DB),
		mailSender: environment.EMAIL ? new CloudflareMailSender(environment.EMAIL) : null,
		settings: recipient && sender ? { recipient, sender } : null,
	};
};

export const reportUnexpectedError = async (environment: MailEnvironment, source: string, error: unknown): Promise<void> => {
	try {
		const { repository, mailSender, settings } = createErrorNotificationDependencies(environment);
		await new ErrorNotificationUseCase(repository, mailSender, workerClock, settings).report(source, error);
	} catch {
		console.error("error notification could not be started");
	}
};
