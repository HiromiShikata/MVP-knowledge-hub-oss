import { ErrorNotificationUseCase } from "../../domain/usecase/ErrorNotificationUseCase";
import { workerClock } from "../clock/WorkerClock";
import { D1ErrorNotificationRepository } from "../repository/D1ErrorNotificationRepository";
import { CloudflareMailSender } from "./CloudflareMailSender";

export type MailEnvironment = { DB: D1Database; EMAIL?: SendEmail; MAIL_SENDER_ADDRESS?: string; OPERATOR_EMAIL_ADDRESS?: string };

export const reportUnexpectedError = async (environment: MailEnvironment, source: string, error: unknown): Promise<void> => {
	try {
		const recipient = environment.OPERATOR_EMAIL_ADDRESS?.trim();
		const sender = environment.MAIL_SENDER_ADDRESS?.trim();
		await new ErrorNotificationUseCase(
			new D1ErrorNotificationRepository(environment.DB),
			environment.EMAIL ? new CloudflareMailSender(environment.EMAIL) : null,
			workerClock,
			recipient && sender ? { recipient, sender } : null,
		).report(source, error);
	} catch {
		console.error("error notification could not be started");
	}
};
