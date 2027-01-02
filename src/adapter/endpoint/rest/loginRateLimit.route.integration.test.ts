import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { jsonRequest, responseJson } from "./api.testSupport";

const correctPassword = "ExampleOnlyPassword!2026";
const wrongPassword = "WrongPassword!2026";
const accountEmail = "super-admin@example.com";
const maximumAttemptsPerWindow = 30;

const attempt = (email: string, password: string, clientAddress: string) =>
	SELF.fetch(jsonRequest("/api/sessions", "POST", { email, password }, undefined, clientAddress));

const attemptUntilRefused = async (email: string, password: string, clientAddress: string) => {
	const answered: number[] = [];
	for (let count = 0; count < maximumAttemptsPerWindow; count += 1) {
		const response = await attempt(email, password, clientAddress);
		if (response.status === 429) return { answered, refused: response };
		answered.push(response.status);
	}
	throw new Error("the login limit was not reached");
};

describe("password login attempt limits on the sessions route", () => {
	it("refuses attempts beyond the limit for one account from one address, even with the correct password", async () => {
		const address = `attempt-limit-${crypto.randomUUID()}`;
		const { answered, refused } = await attemptUntilRefused(accountEmail, wrongPassword, address);
		expect(answered.length).toBeGreaterThanOrEqual(10);
		expect(answered.every((status) => status === 401)).toBe(true);
		expect(await responseJson<{ error: string }>(refused)).toEqual({ error: "login_rate_limited" });
		expect((await attempt(accountEmail, correctPassword, address)).status).toBe(429);
	});

	it("does not keep another address out of the same account after an attacker exhausts the limit", async () => {
		const attackerAddress = `attacker-${crypto.randomUUID()}`;
		const ownerAddress = `owner-${crypto.randomUUID()}`;
		await attemptUntilRefused(accountEmail, wrongPassword, attackerAddress);
		expect((await attempt(accountEmail, correctPassword, ownerAddress)).status).toBe(201);
	});
});
