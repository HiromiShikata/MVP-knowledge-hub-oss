import { describe, expect, it } from "vitest";
import { runDeployCli } from "./deployCli.ts";

const captureIo = () => {
	const output = { stdout: "", stderr: "" };
	return {
		output,
		io: {
			write: (text: string) => {
				output.stdout += text;
			},
			writeError: (text: string) => {
				output.stderr += text;
			},
		},
	};
};

describe("runDeployCli resolve-production", () => {
	it.each([
		{ name: "no environment", env: {} },
		{ name: "the confirmation without the event name", env: { DEPLOY_CONFIRMATION: "production" } },
		{ name: "an empty confirmation", env: { EVENT_NAME: "workflow_dispatch", DEPLOY_CONFIRMATION: "" } },
		{ name: "a confirmation naming staging", env: { EVENT_NAME: "workflow_dispatch", DEPLOY_CONFIRMATION: "staging" } },
	])("exits 1 for $name", async ({ env }) => {
		const { io, output } = captureIo();

		expect(await runDeployCli(["resolve-production"], env, io)).toBe(1);
		expect(output.stderr).not.toBe("");
	});

	it("exits 0 for a manual dispatch that types production", async () => {
		const { io } = captureIo();

		expect(await runDeployCli(["resolve-production"], { EVENT_NAME: "workflow_dispatch", DEPLOY_CONFIRMATION: "production" }, io)).toBe(0);
	});
});

describe("runDeployCli check-inputs", () => {
	it("exits 1 and names each missing input", async () => {
		const { io, output } = captureIo();

		expect(await runDeployCli(["check-inputs"], {}, io)).toBe(1);
		expect(output.stderr).toContain("CLOUDFLARE_API_TOKEN");
		expect(output.stderr).toContain("D1_DATABASE_ID");
	});
});

describe("runDeployCli deploy", () => {
	it("stops before any Cloudflare command when an input is missing", async () => {
		const { io, output } = captureIo();

		expect(await runDeployCli(["deploy"], { GITHUB_SHA: "0123456789abcdef0123456789abcdef01234567" }, io)).toBe(1);
		expect(output.stderr).toContain("CLOUDFLARE_API_TOKEN");
		expect(output.stdout).toBe("");
	});
});

describe("runDeployCli", () => {
	it.each([
		{ name: "no subcommand", args: [] },
		{ name: "an unknown subcommand", args: ["deploy-everything"] },
	])("exits 2 for $name", async ({ args }) => {
		const { io, output } = captureIo();

		expect(await runDeployCli(args, {}, io)).toBe(2);
		expect(output.stderr).not.toBe("");
	});
});
