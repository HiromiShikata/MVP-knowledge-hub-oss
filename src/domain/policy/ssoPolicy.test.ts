import { describe, expect, it } from "vitest";
import { DomainError } from "../usecase/DomainError";
import { codeChallengeOf, emailDomainOf, isAllowedIdentityProviderUrl, isValidEmailDomain, requireVerifiedEmail } from "./ssoPolicy";

const errorCodeOf = (action: () => unknown) => {
	try {
		action();
	} catch (error) {
		return error instanceof DomainError ? error.code : "not a DomainError";
	}
	return "no error";
};

describe("isAllowedIdentityProviderUrl", () => {
	it("accepts only https URLs with a public host and no credentials", () => {
		const cases: [string, boolean][] = [
			["https://idp.example.com", true],
			["https://idp.example.com/realms/main", true],
			["http://idp.example.com", false],
			["ftp://idp.example.com", false],
			["https://localhost/", false],
			["https://service.localhost/", false],
			["https://127.0.0.1/", false],
			["https://0x7f.0.0.1/", false],
			["https://10.0.0.5/", false],
			["https://172.16.9.1/", false],
			["https://192.168.1.1/", false],
			["https://169.254.169.254/", false],
			["https://100.64.0.1/", false],
			["https://[::1]/", false],
			["https://[fd00::1]/", false],
			["https://[fe80::1]/", false],
			["https://[::ffff:10.0.0.1]/", false],
			["https://service.internal/", false],
			["https://printer.local/", false],
			["https://user:secret@idp.example.com/", false],
			["not a url", false],
		];
		expect(cases.filter(([url, allowed]) => isAllowedIdentityProviderUrl(url) !== allowed)).toEqual([]);
	});
});

describe("codeChallengeOf", () => {
	it("computes the S256 challenge of the RFC 7636 appendix B example", async () => {
		expect(await codeChallengeOf("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk")).toBe("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
	});
});

describe("email domain", () => {
	it("takes the lower-cased domain of an address and accepts only a dotted hostname", () => {
		expect(emailDomainOf("Member@Example.COM")).toBe("example.com");
		expect(
			[
				["example.com", true],
				["sub.example.co.jp", true],
				["localhost", false],
				["exa mple.com", false],
				["example.com.", false],
			].filter(([domain, valid]) => isValidEmailDomain(domain as string) !== valid),
		).toEqual([]);
	});
});

describe("requireVerifiedEmail", () => {
	it("returns the email only when email_verified is exactly true", () => {
		expect(requireVerifiedEmail({ email: "member@example.com", emailVerified: true })).toBe("member@example.com");
		expect(errorCodeOf(() => requireVerifiedEmail({ email: "member@example.com", emailVerified: false }))).toBe("sso_email_unverified");
		expect(errorCodeOf(() => requireVerifiedEmail({ email: "member@example.com", emailVerified: "true" }))).toBe("sso_email_unverified");
		expect(errorCodeOf(() => requireVerifiedEmail({ email: "member@example.com" }))).toBe("sso_email_unverified");
		expect(errorCodeOf(() => requireVerifiedEmail({ emailVerified: true }))).toBe("sso_user_not_allowed");
	});
});
