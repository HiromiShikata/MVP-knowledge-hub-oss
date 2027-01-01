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
				bindings: {
					TEST_MIGRATIONS: await readD1Migrations(path.join(import.meta.dirname, "migrations")),
					STRIPE_WEBHOOK_SECRET: "whsec_integration_test",
					PAID_ACCESS_GATE: process.env.PAID_ACCESS_GATE ?? "enabled",
					SECRET_ENCRYPTION_KEY: btoa(String.fromCharCode(...new Uint8Array(32).fill(7))),
					CONTRACT_END_ENABLED: process.env.CONTRACT_END_ENABLED ?? "true",
				},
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
