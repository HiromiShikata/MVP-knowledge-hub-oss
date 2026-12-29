import type { MailSender } from "../../../domain/usecase/adapter-interface/MailSender";
import { DomainError } from "../../../domain/usecase/DomainError";
import { requireEmail } from "../../../domain/usecase/input";
import { PasswordResetUseCase } from "../../../domain/usecase/PasswordResetUseCase";
import { workerClock } from "../../clock/WorkerClock";
import { CloudflareMailSender } from "../../mail/CloudflareMailSender";
import { reportUnexpectedError } from "../../mail/reportUnexpectedError";
import { createD1Repositories } from "../../repository/createD1Repositories";
import { D1PasswordResetRepository } from "../../repository/D1PasswordResetRepository";
import { json, noContent, readInput } from "./http";

export type PasswordResetEnvironment = {
	DB: D1Database;
	EMAIL?: SendEmail;
	MAIL_SENDER_ADDRESS?: string;
	OPERATOR_EMAIL_ADDRESS?: string;
	PUBLIC_APP_URL?: string;
	PASSWORD_RESET_ENABLED?: string;
};

const unboundMailSender: MailSender = {
	send: async () => {
		throw new Error("EMAIL binding is not configured");
	},
};

const createUseCase = (environment: PasswordResetEnvironment) => {
	const repositories = createD1Repositories(environment.DB);
	return new PasswordResetUseCase(
		{
			users: repositories.users,
			tenants: repositories.tenants,
			auditLogs: repositories.auditLogs,
			passwordResets: new D1PasswordResetRepository(environment.DB),
		},
		environment.EMAIL ? new CloudflareMailSender(environment.EMAIL) : unboundMailSender,
		workerClock,
		{ appOrigin: environment.PUBLIC_APP_URL?.trim() ?? "", sender: environment.MAIL_SENDER_ADDRESS?.trim() ?? "" },
	);
};

export const handlePasswordReset = async (
	request: Request,
	url: URL,
	environment: PasswordResetEnvironment,
	ctx: ExecutionContext,
): Promise<Response | null> => {
	const isRequest = url.pathname === "/api/password-reset-requests" && request.method === "POST";
	const completion = url.pathname.match(/^\/api\/password-resets\/([^/]+)\/completion$/);
	if (!isRequest && !(completion && request.method === "POST")) return null;
	if (environment.PASSWORD_RESET_ENABLED !== "true") throw new DomainError("not_found");
	if (isRequest) {
		const email = requireEmail((await readInput(request)).email);
		ctx.waitUntil(
			(async () => {
				try {
					await createUseCase(environment).request(email);
				} catch (error) {
					await reportUnexpectedError(environment, "password reset request", error);
				}
			})(),
		);
		return json({ status: "accepted" }, 202);
	}
	await createUseCase(environment).complete(decodeURIComponent(completion?.[1] ?? ""), await readInput(request));
	return noContent();
};
