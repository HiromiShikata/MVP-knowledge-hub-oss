import { DomainError } from "../../../domain/usecase/DomainError";
import type { Input } from "../../../domain/usecase/input";

export type RateLimitBinding = {
	limit: (options: { key: string }) => Promise<{ success: boolean }>;
};

export type LoginRateLimitEnvironment = {
	LOGIN_ATTEMPT_BY_ADDRESS_AND_EMAIL_RATE_LIMIT?: RateLimitBinding;
	LOGIN_ATTEMPT_BY_ADDRESS_RATE_LIMIT?: RateLimitBinding;
};

const withinLimit = async (binding: RateLimitBinding | undefined, key: string): Promise<boolean> => {
	if (!binding) throw new DomainError("rate_limit_unavailable");
	try {
		return (await binding.limit({ key })).success;
	} catch {
		throw new DomainError("rate_limit_unavailable");
	}
};

/*
 * Every password login attempt is counted twice: once per (source address, account) pair and once per
 * source address. The pair counter stops one source from guessing one account; the address counter stops
 * one source from spraying many accounts. A different source address has its own pair counter, so a third
 * party cannot keep the account owner out.
 */
export const enforceLoginAttemptLimit = async (request: Request, input: Input, environment: LoginRateLimitEnvironment): Promise<void> => {
	const clientAddress = request.headers.get("cf-connecting-ip") ?? "unknown";
	const email = typeof input.email === "string" ? input.email.trim().toLowerCase() : "";
	const [withinPairLimit, withinAddressLimit] = await Promise.all([
		withinLimit(environment.LOGIN_ATTEMPT_BY_ADDRESS_AND_EMAIL_RATE_LIMIT, `${clientAddress}|${email}`),
		withinLimit(environment.LOGIN_ATTEMPT_BY_ADDRESS_RATE_LIMIT, clientAddress),
	]);
	if (!withinPairLimit || !withinAddressLimit) throw new DomainError("login_rate_limited");
};
