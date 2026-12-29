import { defineConfig } from "vitest/config";

export default defineConfig({
	test: {
		testTimeout: 120000,
		include: ["src/**/*.test.ts", "scripts/**/*.test.ts"],
		exclude: ["src/**/*.integration.test.ts", "src/**/*.testSupport.ts"],
		environment: "node",
	},
});
