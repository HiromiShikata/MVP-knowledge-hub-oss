import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, api } from "./api";

const respond = (status: number, body: unknown) =>
	new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("api", () => {
	afterEach(() => vi.unstubAllGlobals());

	it.each([
		{ name: "returns the parsed body of a success response", status: 201, body: { user: { id: "u1" } }, expected: { user: { id: "u1" } } },
		{ name: "returns null for a 204 response", status: 204, body: undefined, expected: null },
	])("$name", async ({ status, body, expected }) => {
		vi.stubGlobal(
			"fetch",
			vi.fn(async () => respond(status, body)),
		);
		await expect(api("/sessions", "POST", { email: "a@example.com", password: "p" })).resolves.toEqual(expected);
	});

	it.each([
		{ name: "throws the error code of a 401 response", status: 401, body: { error: "invalid_credentials" }, code: "invalid_credentials" },
		{ name: "falls back to internal_error when the error body is not JSON", status: 500, body: undefined, code: "internal_error" },
	])("$name", async ({ status, body, code }) => {
		vi.stubGlobal(
			"fetch",
			vi.fn(async () => respond(status, body)),
		);
		const error = await api("/sessions", "POST", {}).catch((caught: unknown) => caught);
		expect(error).toBeInstanceOf(ApiError);
		expect(error).toMatchObject({ status, code });
	});

	it("sends the JSON body with a content-type header and the /api prefix", async () => {
		const fetchMock = vi.fn(async () => respond(201, { user: {} }));
		vi.stubGlobal("fetch", fetchMock);
		await api("/sessions", "POST", { email: "a@example.com", password: "p" });
		expect(fetchMock).toHaveBeenCalledWith("/api/sessions", {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ email: "a@example.com", password: "p" }),
		});
	});
});
