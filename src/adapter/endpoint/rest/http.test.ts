import { describe, expect, it } from "vitest";
import { DomainError } from "../../../domain/usecase/DomainError";
import { errorResponse } from "./http";

describe("errorResponse", () => {
	it.each([
		{ name: "code only", error: new DomainError("forbidden"), status: 403, body: { error: "forbidden" } },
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
