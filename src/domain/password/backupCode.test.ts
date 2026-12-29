import { describe, expect, it } from "vitest";
import { backupCodeCount, generateBackupCodes, hashBackupCode, normalizeBackupCode } from "./backupCode";

describe("backup codes", () => {
	it("generates ten one-time codes of 80 bits (16 Base32 characters) in the grouped format", () => {
		const codes = generateBackupCodes();
		expect(backupCodeCount).toBe(10);
		expect(codes).toHaveLength(10);
		expect(new Set(codes).size).toBe(10);
		for (const code of codes) {
			expect(code).toMatch(/^[A-Z2-7]{4}-[A-Z2-7]{4}-[A-Z2-7]{4}-[A-Z2-7]{4}$/);
			expect(normalizeBackupCode(code)).toHaveLength(16);
		}
	});

	it("stores a SHA-256 hash of the code that is not the plaintext", async () => {
		const [code] = generateBackupCodes();
		const hash = await hashBackupCode(code);
		expect(hash).toMatch(/^[0-9a-f]{64}$/);
		expect(hash).not.toBe(normalizeBackupCode(code));
		expect(hash).not.toContain(normalizeBackupCode(code).toLowerCase());
	});

	it.each([
		[" abcd-2345 ", "ABCD2345"],
		["abcd 2345", "ABCD2345"],
		["AbCd-2 3 4 5", "ABCD2345"],
	])("normalizes spaces, dashes, and case", (input, expected) => {
		expect(normalizeBackupCode(input)).toBe(expected);
	});

	it("hashes the normalized code as lowercase SHA-256 hex", async () => {
		expect(await hashBackupCode(" abcd-2345 ")).toBe("a00d76646eba91b057841554d5c8334f498dc592ed744bce404f21fe271cd36e");
		expect(await hashBackupCode("ABCD2345")).toBe(await hashBackupCode("abcd 2345"));
	});
});
