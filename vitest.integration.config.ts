import path from "node:path";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig(async () => ({
	plugins: [
		cloudflareTest({
			wrangler: { configPath: "./wrangler.toml" },
			remoteBindings: false,
			miniflare: {
				compatibilityDate: "2026-08-22",
				bindings: { TEST_MIGRATIONS: await readD1Migrations(path.join(import.meta.dirname, "migrations")) },
			},
		}),
	],
	test: {
		testTimeout: 120000,
		hookTimeout: 120000,
		fileParallelism: false,
		include: ["src/**/*.integration.test.ts"],
		setupFiles: ["./src/adapter/endpoint/rest/seed.testSupport.ts"],
	},
}));
