import { describe, expect, it } from "vitest";
import { isAcceptablePassword } from "./passwordPolicy";

describe("isAcceptablePassword", () => {
	it.each([
		{ password: "", expected: false },
		{ password: "1234567", expected: false },
		{ password: "12345678", expected: true },
		{ password: "a".repeat(128), expected: true },
		{ password: "a".repeat(129), expected: false },
	])("returns $expected for a password of $password.length characters", ({ password, expected }) => {
		expect(isAcceptablePassword(password)).toBe(expected);
	});
});
