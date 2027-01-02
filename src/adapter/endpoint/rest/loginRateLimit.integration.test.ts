import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { jsonRequest, responseJson } from "./api.testSupport";

const correctPassword = "ExampleOnlyPassword!2026";
const wrongPassword = "WrongPassword!2026";
const ownerEmail = "owner@example.com";

const attempt = (email: string, password: string, clientAddress: string) =>
	SELF.fetch(jsonRequest("/api/sessions", "POST", { email, password }, undefined, clientAddress));

describe("password login attempt limits", () => {
	it("refuses attempts beyond the limit for one account from one address, even with the correct password", async () => {
		const address = `attempt-limit-${crypto.randomUUID()}`;
		for (let count = 0; count < 10; count += 1) {
			expect((await attempt(ownerEmail, wrongPassword, address)).status).toBe(401);
		}
		const refused = await attempt(ownerEmail, correctPassword, address);
		expect(refused.status).toBe(429);
		expect(await responseJson<{ error: string }>(refused)).toEqual({ error: "login_rate_limited" });
	});

	it("does not keep another address out of the same account after an attacker exhausts the limit", async () => {
		const attackerAddress = `attacker-${crypto.randomUUID()}`;
		const ownerAddress = `owner-${crypto.randomUUID()}`;
		for (let count = 0; count < 10; count += 1) {
			await attempt(ownerEmail, wrongPassword, attackerAddress);
		}
		expect((await attempt(ownerEmail, wrongPassword, attackerAddress)).status).toBe(429);
		expect((await attempt(ownerEmail, correctPassword, ownerAddress)).status).toBe(201);
	});

	it("limits the attempts from one address across accounts", async () => {
		const address = `spray-${crypto.randomUUID()}`;
		for (let count = 0; count < 60; count += 1) {
			expect((await attempt(`nobody-${count}@example.com`, wrongPassword, address)).status).toBe(401);
		}
		const refused = await attempt("nobody-60@example.com", wrongPassword, address);
		expect(refused.status).toBe(429);
		expect(await responseJson<{ error: string }>(refused)).toEqual({ error: "login_rate_limited" });
	});
});
