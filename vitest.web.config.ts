import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
	plugins: [react()],
	test: {
		testTimeout: 30000,
		pool: "vmThreads",
		fileParallelism: false,
		include: ["src/web/**/*.test.ts", "src/web/**/*.test.tsx"],
		environment: "jsdom",
		globals: true,
		setupFiles: ["src/web/test-setup.ts"],
	},
});
