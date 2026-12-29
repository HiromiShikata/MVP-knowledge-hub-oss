import { describe, expect, it } from "vitest";
import { checkFetchableUrl } from "./webPageUrlPolicy";

const reasonOf = (value: unknown) => {
	const checked = checkFetchableUrl(value);
	return checked.ok ? "ok" : checked.reason;
};

describe("checkFetchableUrl", () => {
	it("accepts http and https pages on the default ports of public host names", () => {
		expect(reasonOf("https://example.com/knowledge/returns")).toBe("ok");
		expect(reasonOf("http://example.com/")).toBe("ok");
		expect(reasonOf("https://example.com:443/a")).toBe("ok");
	});

	it("rejects other schemes, credentials, and non-default ports", () => {
		expect(reasonOf("ftp://example.com/a")).toBe("scheme");
		expect(reasonOf("file:///etc/passwd")).toBe("scheme");
		expect(reasonOf("javascript:alert(1)")).toBe("scheme");
		expect(reasonOf("https://user:secret@example.com/")).toBe("credentials");
		expect(reasonOf("https://user@example.com/")).toBe("credentials");
		expect(reasonOf("https://example.com:8443/")).toBe("port");
	});

	it("rejects IP addresses, including forms that the URL parser normalizes", () => {
		expect(reasonOf("http://127.0.0.1/")).toBe("address");
		expect(reasonOf("http://10.0.0.5/admin")).toBe("address");
		expect(reasonOf("http://2130706433/")).toBe("address");
		expect(reasonOf("http://[::1]/")).toBe("address");
	});

	it("rejects localhost, internal suffixes, and single-label host names", () => {
		expect(reasonOf("http://localhost/")).toBe("internal_host");
		expect(reasonOf("http://wiki.localhost/")).toBe("internal_host");
		expect(reasonOf("https://printer.local/")).toBe("internal_host");
		expect(reasonOf("https://wiki.internal/")).toBe("internal_host");
		expect(reasonOf("https://intranet/")).toBe("address");
	});

	it("rejects empty, malformed, and overlong input", () => {
		expect(reasonOf(undefined)).toBe("invalid_url");
		expect(reasonOf("")).toBe("invalid_url");
		expect(reasonOf("not a url")).toBe("invalid_url");
		expect(reasonOf(`https://example.com/${"a".repeat(2100)}`)).toBe("invalid_url");
	});
});
