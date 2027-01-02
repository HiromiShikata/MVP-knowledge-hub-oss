import { describe, expect, it } from "vitest";
import { DomainError } from "../../../domain/usecase/DomainError";
import { errorResponse, readInput } from "./http";

describe("errorResponse", () => {
	it.each([
		{ name: "code only", error: new DomainError("forbidden"), status: 403, body: { error: "forbidden" } },
		{ name: "login rate limit", error: new DomainError("login_rate_limited"), status: 429, body: { error: "login_rate_limited" } },
		{ name: "rate limit unavailable", error: new DomainError("rate_limit_unavailable"), status: 503, body: { error: "rate_limit_unavailable" } },
		{
			name: "rows",
			error: new DomainError("invalid_csv", [{ line: 2, code: "bad" }]),
			status: 400,
			body: { error: "invalid_csv", rows: [{ line: 2, code: "bad" }] },
		},
		{
			name: "values with no rows",
			error: new DomainError("forbidden", [], { remaining: 3, retryable: false }),
			status: 403,
			body: { error: "forbidden", remaining: 3, retryable: false },
		},
		{
			name: "values with rows",
			error: new DomainError("invalid_csv", [{ line: 2, code: "bad" }], { remaining: 0 }),
			status: 400,
			body: { error: "invalid_csv", rows: [{ line: 2, code: "bad" }], remaining: 0 },
		},
	])("responds with the code, rows and values for $name", async ({ error, status, body }) => {
		const response = errorResponse(error);

		expect(response.status).toBe(status);
		expect(await response.json()).toEqual(body);
	});
});

const maximumBodyBytes = 3_000_000;

const streamedRequest = (chunkCount: number, chunkBytes: number) => {
	const pulled = { chunks: 0 };
	const chunk = new TextEncoder().encode("a".repeat(chunkBytes));
	const body = new ReadableStream<Uint8Array>({
		pull(controller) {
			if (pulled.chunks >= chunkCount) {
				controller.close();
				return;
			}
			pulled.chunks += 1;
			controller.enqueue(chunk);
		},
	});
	const request = new Request("https://example.com/api/sessions", { method: "POST", body, duplex: "half" } as RequestInit);
	return { request, pulled, chunkCount };
};

describe("readInput", () => {
	it.each([
		{ name: "an object within the limit", body: '{"email":"a@example.com"}', input: { email: "a@example.com" } },
		{ name: "an empty body", body: "", input: {} },
	])("accepts $name", async ({ body, input }) => {
		expect(await readInput(new Request("https://example.com/api/sessions", { method: "POST", body }))).toEqual(input);
	});

	it("accepts a body whose UTF-8 size exceeds the character limit but whose character count is within it", async () => {
		const body = `{"value":"${"é".repeat(400_000)}"}`;

		expect(body.length).toBeLessThanOrEqual(1_000_000);
		expect(await readInput(new Request("https://example.com/api/sessions", { method: "POST", body }))).toEqual({ value: "é".repeat(400_000) });
	});

	it("rejects a body with more than the character limit", async () => {
		const body = `{"value":"${"a".repeat(1_000_000)}"}`;

		await expect(readInput(new Request("https://example.com/api/sessions", { method: "POST", body }))).rejects.toMatchObject({
			code: "invalid_input",
		});
	});

	it("stops reading a streamed body once it exceeds the limit", async () => {
		const { request, pulled, chunkCount } = streamedRequest(40, 100_000);

		await expect(readInput(request)).rejects.toMatchObject({ code: "invalid_input" });
		expect(pulled.chunks).toBeLessThan(chunkCount);
		expect(pulled.chunks * 100_000).toBeLessThanOrEqual(maximumBodyBytes + 2 * 100_000);
	});
});
