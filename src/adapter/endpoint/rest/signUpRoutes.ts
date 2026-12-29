import type { Clock } from "../../../domain/usecase/adapter-interface/Clock";
import type { CurrentUser } from "../../../domain/usecase/CurrentUser";
import { DomainError } from "../../../domain/usecase/DomainError";
import { type SignUpMailSettings, SignUpUseCase } from "../../../domain/usecase/SignUpUseCase";
import { CloudflareMailSender } from "../../mail/CloudflareMailSender";
import { createD1SignUpRepositories } from "../../repository/createD1SignUpRepositories";
import { json, readInput } from "./http";

export type SignUpEnvironment = { DB: D1Database; EMAIL?: SendEmail; MAIL_SENDER_ADDRESS?: string; PUBLIC_BASE_URL?: string };

const mailSettingsOf = (environment: SignUpEnvironment): SignUpMailSettings | null => {
	const sender = environment.MAIL_SENDER_ADDRESS?.trim();
	const publicBaseUrl = environment.PUBLIC_BASE_URL?.trim();
	return environment.EMAIL && sender && publicBaseUrl ? { mailSender: new CloudflareMailSender(environment.EMAIL), sender, publicBaseUrl } : null;
};

export const handleSignUpPublic = async (request: Request, url: URL, environment: SignUpEnvironment, clock: Clock): Promise<Response | null> => {
	const repositories = createD1SignUpRepositories(environment.DB);
	if (url.pathname === "/api/sign-ups" && request.method === "POST") {
		await new SignUpUseCase(repositories, clock, mailSettingsOf(environment)).request(await readInput(request), request.headers.get("cf-connecting-ip"));
		return json({ status: "accepted" }, 202);
	}
	const confirmation = url.pathname.match(/^\/api\/sign-up-confirmations\/([^/]+)$/);
	if (confirmation && request.method === "POST") return json(await new SignUpUseCase(repositories, clock, null).confirm(confirmation[1]), 201);
	return null;
};

export const handleSignUpSettings = async (request: Request, current: CurrentUser, environment: SignUpEnvironment, clock: Clock): Promise<Response> => {
	const useCase = new SignUpUseCase(createD1SignUpRepositories(environment.DB), clock, null);
	if (request.method === "GET") return json(await useCase.getSettings(current));
	if (request.method === "PUT") return json(await useCase.updateSettings(current, await readInput(request)));
	throw new DomainError("not_found");
};
