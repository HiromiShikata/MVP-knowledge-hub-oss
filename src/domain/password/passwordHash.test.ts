import { describe, expect, it } from "vitest";
import { hashPassword, verifyPassword } from "./passwordHash";

describe("password hash", () => {
	it("uses a non-reversible salted PBKDF2 hash and verifies only the original password", async () => {
		const firstHash = await hashPassword("correct horse battery staple");
		const secondHash = await hashPassword("correct horse battery staple");
		expect(firstHash).not.toBe("correct horse battery staple");
		expect(firstHash).not.toBe(secondHash);
		expect(await verifyPassword("correct horse battery staple", firstHash)).toBe(true);
		expect(await verifyPassword("wrong password", firstHash)).toBe(false);
	});
});
