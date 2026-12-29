import { describe, expect, it } from "vitest";
import { matchTotp, timeStepAt, totpAllowedStepDrift, totpCode, totpDigits, totpStepSeconds } from "./totp";

const base32Alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const toBase32 = (text: string) => {
	let buffer = 0;
	let bits = 0;
	let output = "";
	for (const byte of new TextEncoder().encode(text)) {
		buffer = ((buffer << 8) | byte) & 0xffff;
		bits += 8;
		while (bits >= 5) {
			output += base32Alphabet[(buffer >>> (bits - 5)) & 31];
			bits -= 5;
		}
	}
	if (bits > 0) output += base32Alphabet[(buffer << (5 - bits)) & 31];
	return output;
};
const secret = toBase32("12345678901234567890");

describe("TOTP contract", () => {
	it("exports the RFC 6238 parameters", () => {
		expect(totpStepSeconds).toBe(30);
		expect(totpDigits).toBe(6);
		expect(totpAllowedStepDrift).toBe(1);
	});

	it.each([
		[59, "287082"],
		[1111111109, "081804"],
		[1111111111, "050471"],
		[1234567890, "005924"],
		[2000000000, "279037"],
		[20000000000, "353130"],
	])("calculates the six-digit RFC vector at %s", async (unixSeconds, expected) => {
		expect(await totpCode(secret, Math.floor(unixSeconds / 30))).toBe(expected);
	});

	it("derives UTC time steps and accepts only the adjacent three steps", async () => {
		const now = new Date("1970-01-01T00:20:34.000Z");
		const currentStep = timeStepAt(now);
		expect(currentStep).toBe(41);
		expect(await matchTotp(secret, await totpCode(secret, 40), now)).toBe(40);
		expect(await matchTotp(secret, await totpCode(secret, 41), now)).toBe(41);
		expect(await matchTotp(secret, await totpCode(secret, 42), now)).toBe(42);
		expect(await matchTotp(secret, await totpCode(secret, 43), now)).toBeNull();
	});

	it.each(["28708", "2870820", "abcdef", "２８７０８２"])("rejects a non-six-digit ASCII code: %s", async (code) => {
		expect(await matchTotp(secret, code, new Date("1970-01-01T00:00:59.000Z"))).toBeNull();
	});

	it("generates twenty random bytes as an unpadded RFC 4648 Base32 secret", async () => {
		const generated = (await import("./totp")).generateTotpSecret();
		expect(generated).toMatch(/^[A-Z2-7]+$/);
		expect(generated).toHaveLength(32);
	});
});
