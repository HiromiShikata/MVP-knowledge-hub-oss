import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";

const healthRoutes = [
	{ path: "/api/health", status: 200 },
	{ path: "/some-page-that-is-not-api", status: 404 },
] as const;

describe("health REST endpoint", () => {
	it.each(healthRoutes)("returns the expected response for $path", async ({ path, status }) => {
		const response = await SELF.fetch(new Request(`https://test.invalid${path}`));

		expect(response.status).toBe(status);
		if (path === "/api/health") {
			const body = (await response.json()) as { commit: unknown };
			expect(typeof body.commit).toBe("string");
		}
	});
});
