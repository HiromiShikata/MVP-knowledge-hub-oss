import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const deployPath = fileURLToPath(new URL("./deploy.ts", import.meta.url));

describe("deploy entry point", () => {
	it.each([
		{
			name: "deploy with no command arguments",
			args: [],
			expectedError: "Unknown subcommand. Use one of: check-inputs, render-config, put-secrets, verify-commit, deploy.",
		},
		{
			name: "deploy with an unknown command argument",
			args: ["unknown-command"],
			expectedError: "Unknown subcommand. Use one of: check-inputs, render-config, put-secrets, verify-commit, deploy.",
		},
		{
			name: "deploy with the deploy command and an empty environment",
			args: ["deploy"],
			expectedError: "Missing deploy input: CLOUDFLARE_API_TOKEN",
		},
	])("$name", ({ args, expectedError }) => {
		const result = spawnSync(process.execPath, ["--experimental-strip-types", deployPath, ...args], {
			env: { PATH: process.env.PATH ?? "" },
			encoding: "utf8",
		});

		expect(result.status).not.toBe(0);
		expect(result.stderr).toContain(expectedError);
		if (args[0] === "deploy") {
			expect(result.stderr).not.toContain("wrangler");
			expect(result.stdout).toBe("");
		}
	});
});
