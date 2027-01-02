import { describe, expect, it } from "vitest";
import { validateCredential } from "./credential";

describe("validateCredential", () => {
	it.each([
		{ name: "accepts an address and a password", credential: { email: "user@example.com", password: "secret" }, errors: { email: null, password: null } },
		{ name: "requires the address", credential: { email: "", password: "secret" }, errors: { email: "required", password: null } },
		{ name: "rejects an address without a domain", credential: { email: "user@example", password: "secret" }, errors: { email: "invalid", password: null } },
		{ name: "rejects an address with spaces", credential: { email: "us er@example.com", password: "secret" }, errors: { email: "invalid", password: null } },
		{ name: "requires the password", credential: { email: "user@example.com", password: "" }, errors: { email: null, password: "required" } },
		{ name: "reports both fields when both are empty", credential: { email: " ", password: "" }, errors: { email: "required", password: "required" } },
	])("$name", ({ credential, errors }) => {
		expect(validateCredential(credential)).toEqual(errors);
	});
});
