import { DomainError, type DomainErrorCode } from "../../../domain/usecase/DomainError";
import type { Input } from "../../../domain/usecase/input";
import { sessionLifetimeSeconds } from "../../../domain/usecase/SessionUseCase";

const statusByCode: Record<DomainErrorCode, number> = {
	invalid_input: 400,
	invalid_csv: 400,
	invalid_credentials: 401,
	unauthenticated: 401,
	forbidden: 403,
	permission_not_held: 403,
	not_found: 404,
	invitation_not_found: 404,
	invitation_expired: 410,
	invitation_used: 410,
	password_reset_not_found: 404,
	password_reset_expired: 410,
	password_reset_used: 410,
	email_taken: 409,
	slug_taken: 409,
	name_taken: 409,
	cannot_disable_self: 409,
	last_owner: 409,
	owner_role_fixed: 409,
	organization_cycle: 409,
	has_children: 409,
	knowledge_url_rejected: 400,
	knowledge_fetch_failed: 502,
	source_taken: 409,
	answer_unavailable: 503,
	question_limit_reached: 429,
	payment_required: 402,
	already_subscribed: 409,
	subscription_not_found: 404,
	checkout_in_progress: 409,
	billing_not_configured: 503,
	invalid_webhook_signature: 400,
	invalid_second_factor_code: 401,
	second_factor_challenge_invalid: 401,
	second_factor_locked: 429,
	login_rate_limited: 429,
	rate_limit_unavailable: 503,
	two_factor_already_enabled: 409,
	two_factor_not_enabled: 409,
	two_factor_enrollment_missing: 409,
	two_factor_setup_required: 403,
	sign_up_closed: 403,
	sign_up_not_found: 404,
	sign_up_expired: 410,
	sign_up_used: 410,
};

const maximumBodyCharacters = 1_000_000;
const maximumBodyBytes = maximumBodyCharacters * 3;

export const json = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
	new Response(JSON.stringify(data), {
		status,
		headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", ...headers },
	});

export const noContent = (headers: Record<string, string> = {}) => new Response(null, { status: 204, headers });

export const errorResponse = (error: unknown) => {
	if (!(error instanceof DomainError)) {
		console.error(error);
		return json({ error: "internal_error" }, 500);
	}
	return json({ ...error.values, error: error.code, ...(error.rows.length > 0 ? { rows: error.rows } : {}) }, statusByCode[error.code]);
};

export const readBoundedText = async (request: Request, maximumBytes: number): Promise<string> => {
	if (!request.body) return "";
	const reader = request.body.getReader();
	const decoder = new TextDecoder();
	let receivedBytes = 0;
	let text = "";
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		receivedBytes += value.byteLength;
		if (receivedBytes > maximumBytes) {
			await reader.cancel();
			throw new DomainError("invalid_input");
		}
		text += decoder.decode(value, { stream: true });
	}
	return text + decoder.decode();
};

export const readInput = async (request: Request): Promise<Input> => {
	const text = await readBoundedText(request, maximumBodyBytes);
	if (text.length > maximumBodyCharacters) throw new DomainError("invalid_input");
	if (text === "") return {};
	try {
		const value: unknown = JSON.parse(text);
		if (typeof value === "object" && value !== null && !Array.isArray(value)) return value as Input;
	} catch {
		throw new DomainError("invalid_input");
	}
	throw new DomainError("invalid_input");
};

export const sessionToken = (request: Request) => request.headers.get("cookie")?.match(/(?:^|;\s*)session=([^;]+)/)?.[1] ?? null;

export const sessionCookie = (request: Request, token: string) => {
	const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
	return `session=${token}; Path=/; HttpOnly${secure}; SameSite=Lax; Max-Age=${token ? sessionLifetimeSeconds : 0}`;
};

export const pageParameters = (url: URL) => {
	const read = (name: string, fallback: number, maximum: number) => {
		const value = Number(url.searchParams.get(name) ?? fallback);
		if (!Number.isInteger(value) || value < 0 || value > maximum) throw new DomainError("invalid_input");
		return value;
	};
	return { limit: read("limit", 100, 500), offset: read("offset", 0, Number.MAX_SAFE_INTEGER) };
};
