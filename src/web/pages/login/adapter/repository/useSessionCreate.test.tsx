import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useSessionCreate } from "./useSessionCreate";

const credential = { email: "user@example.com", password: "secret" };
const jsonResponse = (status: number, body: unknown) =>
	new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("useSessionCreate", () => {
	afterEach(() => vi.unstubAllGlobals());

	it("reports pending while the request is in flight, then succeeded", async () => {
		let finish: (response: Response) => void = () => {};
		vi.stubGlobal(
			"fetch",
			vi.fn(() => new Promise<Response>((resolve) => (finish = resolve))),
		);
		const { result } = renderHook(() => useSessionCreate());
		let created: Promise<boolean> = Promise.resolve(false);
		act(() => {
			created = result.current.create(credential);
		});
		expect(result.current.state).toEqual({ status: "pending" });
		await act(async () => finish(jsonResponse(201, { user: {} })));
		await expect(created).resolves.toBe(true);
		expect(result.current.state).toEqual({ status: "succeeded" });
	});

	it.each([
		{ name: "keeps the code of invalid credentials", response: () => jsonResponse(401, { error: "invalid_credentials" }), code: "invalid_credentials" },
		{ name: "reports an unexpected server error as internal_error", response: () => jsonResponse(500, undefined), code: "internal_error" },
		{ name: "reports a network failure as network_error", response: () => Promise.reject(new TypeError("fetch failed")), code: "network_error" },
	])("$name", async ({ response, code }) => {
		vi.stubGlobal("fetch", vi.fn(response));
		const { result } = renderHook(() => useSessionCreate());
		let created = true;
		await act(async () => {
			created = await result.current.create(credential);
		});
		expect(created).toBe(false);
		expect(result.current.state).toEqual({ status: "failed", errorCode: code });
	});
});
