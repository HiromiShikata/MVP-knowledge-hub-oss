import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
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
		{ name: "a feature branch ref", env: { EVENT_NAME: "workflow_dispatch", DEPLOY_CONFIRMATION: "production", GITHUB_REF: "refs/heads/feature-branch" } },
	])("exits 1 for $name", async ({ env }) => {
		const { io, output } = captureIo();

		expect(await runDeployCli(["resolve-production"], env, io)).toBe(1);
		expect(output.stderr).not.toBe("");
	});

	it("exits 0 for a manual dispatch that types production", async () => {
		const { io } = captureIo();

		expect(
			await runDeployCli(["resolve-production"], { EVENT_NAME: "workflow_dispatch", DEPLOY_CONFIRMATION: "production", GITHUB_REF: "refs/heads/main" }, io),
		).toBe(0);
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

describe("runDeployCli deploy order", () => {
	const environment = {
		CLOUDFLARE_API_TOKEN: "placeholder-api-token",
		CLOUDFLARE_ACCOUNT_ID: "placeholder-account-id",
		WORKER_NAME: "placeholder-worker",
		D1_DATABASE_NAME: "placeholder-database",
		D1_DATABASE_ID: "placeholder-database-id",
		PUBLIC_APP_URL: "https://example.com",
		WORKER_HEALTH_URL: "https://example.com/api/health",
		MAIL_SENDER_ADDRESS: "sender@example.com",
		OPERATOR_EMAIL_ADDRESS: "operator@example.com",
		GITHUB_SHA: "0123456789abcdef0123456789abcdef01234567",
		SECRET_ENCRYPTION_KEY: "example-secret",
	};
	let temporaryDirectory: string;

	afterEach(() => {
		rmSync(temporaryDirectory, { force: true, recursive: true });
	});

	it.each([
		{ name: "deploy fails after the secret is written", statuses: [0, 0, 1], expectedCalls: 3 },
		{ name: "secret put fails", statuses: [0, 1], expectedCalls: 2 },
		{ name: "migrate fails", statuses: [1], expectedCalls: 1 },
	])("enforces the deployment command order for $name", async ({ statuses, expectedCalls }) => {
		temporaryDirectory = mkdtempSync(join(tmpdir(), "deploy-order-"));
		const calls: { command: string; args: string[]; input: string | undefined }[] = [];
		const scriptedStatuses = [...statuses];
		const { io } = captureIo();
		const dependencies = {
			generatedConfigPath: join(temporaryDirectory, "wrangler.toml"),
			run: (command: string, args: string[], input: string | undefined) => {
				calls.push({ command, args, input });
				return scriptedStatuses.shift() ?? 1;
			},
		};

		const exitCode = await runDeployCli(["deploy"], environment, io, dependencies);

		expect(exitCode).toBe(1);
		expect(calls).toHaveLength(expectedCalls);
		expect(calls[0]?.args).toContain("d1");
		if (statuses.length > 1) {
			expect(calls[1]?.args).toContain("secret");
			expect(calls[1]?.args).toContain("SECRET_ENCRYPTION_KEY");
			expect(calls[1]?.input).toBe(environment.SECRET_ENCRYPTION_KEY);
		}
		if (statuses.length === 3) {
			expect(calls[2]?.args).toContain("deploy");
		}
	});

	it.each([
		{ name: "the gate is unset", gate: undefined },
		{ name: "the gate is empty", gate: "" },
		{ name: "the gate is disabled", gate: "disabled" },
		{ name: "the gate has another value", gate: "unexpected" },
	])("blocks production without an enabled payment gate when $name", async ({ gate }) => {
		temporaryDirectory = mkdtempSync(join(tmpdir(), "deploy-payment-gate-"));
		const calls: { command: string; args: string[]; input: string | undefined }[] = [];
		const { io, output } = captureIo();
		const dependencies = {
			generatedConfigPath: join(temporaryDirectory, "wrangler.toml"),
			run: (command: string, args: string[], input: string | undefined) => {
				calls.push({ command, args, input });
				return 0;
			},
		};

		const exitCode = await runDeployCli(["deploy"], { ...environment, DEPLOY_ENVIRONMENT: "production", PAID_ACCESS_GATE: gate }, io, dependencies);

		expect(exitCode).toBe(1);
		expect(output.stderr).toContain("PAID_ACCESS_GATE");
		expect(calls).toHaveLength(0);
	});

	it.each([
		{ name: "production with an enabled payment gate", env: { DEPLOY_ENVIRONMENT: "production", PAID_ACCESS_GATE: "enabled" } },
		{ name: "staging without a payment gate", env: { DEPLOY_ENVIRONMENT: "staging" } },
	])("runs migrate for $name", async ({ env }) => {
		temporaryDirectory = mkdtempSync(join(tmpdir(), "deploy-payment-gate-"));
		const calls: { command: string; args: string[]; input: string | undefined }[] = [];
		const { io } = captureIo();
		const dependencies = {
			generatedConfigPath: join(temporaryDirectory, "wrangler.toml"),
			run: (command: string, args: string[], input: string | undefined) => {
				calls.push({ command, args, input });
				return 1;
			},
		};

		const exitCode = await runDeployCli(["deploy"], { ...environment, ...env }, io, dependencies);

		expect(exitCode).toBe(1);
		expect(calls).toHaveLength(1);
		expect(calls[0]?.args).toContain("d1");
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
