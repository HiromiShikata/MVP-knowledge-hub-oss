import { describe, expect, it } from "vitest";
import { enforceLoginAttemptLimit, type RateLimitBinding } from "./loginRateLimit";

const countingBinding = (limit: number): RateLimitBinding & { calls: string[] } => {
	const counts = new Map<string, number>();
	const calls: string[] = [];
	return {
		calls,
		limit: async ({ key }) => {
			calls.push(key);
			const next = (counts.get(key) ?? 0) + 1;
			counts.set(key, next);
			return { success: next <= limit };
		},
	};
};

const loginRequest = (clientAddress: string) =>
	new Request("https://test.invalid/api/sessions", { method: "POST", headers: { "cf-connecting-ip": clientAddress } });

describe("enforceLoginAttemptLimit", () => {
	it("refuses the attempt after the pair limit for one address and one account, and keeps other addresses open", async () => {
		const pair = countingBinding(10);
		const address = countingBinding(60);
		const environment = { LOGIN_ATTEMPT_BY_ADDRESS_AND_EMAIL_RATE_LIMIT: pair, LOGIN_ATTEMPT_BY_ADDRESS_RATE_LIMIT: address };
		for (let count = 0; count < 10; count += 1) {
			await enforceLoginAttemptLimit(loginRequest("198.51.100.1"), { email: "Owner@example.com" }, environment);
		}
		await expect(enforceLoginAttemptLimit(loginRequest("198.51.100.1"), { email: "owner@example.com" }, environment)).rejects.toMatchObject({
			code: "login_rate_limited",
		});
		await expect(enforceLoginAttemptLimit(loginRequest("198.51.100.2"), { email: "owner@example.com" }, environment)).resolves.toBeUndefined();
		expect(pair.calls[0]).toBe("198.51.100.1|owner@example.com");
	});

	it("refuses the attempt after the address limit across accounts", async () => {
		const environment = {
			LOGIN_ATTEMPT_BY_ADDRESS_AND_EMAIL_RATE_LIMIT: countingBinding(100),
			LOGIN_ATTEMPT_BY_ADDRESS_RATE_LIMIT: countingBinding(3),
		};
		for (const email of ["a@example.com", "b@example.com", "c@example.com"]) {
			await enforceLoginAttemptLimit(loginRequest("198.51.100.3"), { email }, environment);
		}
		await expect(enforceLoginAttemptLimit(loginRequest("198.51.100.3"), { email: "d@example.com" }, environment)).rejects.toMatchObject({
			code: "login_rate_limited",
		});
	});

	it("keys an absent source address as unknown", async () => {
		const pair = countingBinding(10);
		await enforceLoginAttemptLimit(
			new Request("https://test.invalid/api/sessions", { method: "POST" }),
			{ email: "x@example.com" },
			{
				LOGIN_ATTEMPT_BY_ADDRESS_AND_EMAIL_RATE_LIMIT: pair,
				LOGIN_ATTEMPT_BY_ADDRESS_RATE_LIMIT: countingBinding(60),
			},
		);
		expect(pair.calls).toEqual(["unknown|x@example.com"]);
	});

	it("fails closed when a limit binding is not configured", async () => {
		await expect(
			enforceLoginAttemptLimit(
				loginRequest("198.51.100.4"),
				{ email: "owner@example.com" },
				{
					LOGIN_ATTEMPT_BY_ADDRESS_RATE_LIMIT: countingBinding(60),
				},
			),
		).rejects.toMatchObject({ code: "rate_limit_unavailable" });
	});

	it("fails closed when a limit binding errors", async () => {
		const failing: RateLimitBinding = {
			limit: async () => {
				throw new Error("binding unavailable");
			},
		};
		await expect(
			enforceLoginAttemptLimit(
				loginRequest("198.51.100.5"),
				{ email: "owner@example.com" },
				{
					LOGIN_ATTEMPT_BY_ADDRESS_AND_EMAIL_RATE_LIMIT: failing,
					LOGIN_ATTEMPT_BY_ADDRESS_RATE_LIMIT: countingBinding(60),
				},
			),
		).rejects.toMatchObject({ code: "rate_limit_unavailable" });
	});
});
