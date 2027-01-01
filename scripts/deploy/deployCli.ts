import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import {
	assertCommitSha,
	missingDeployNames,
	optionalSecretNames,
	optionalVariableNames,
	renderWranglerConfig,
	resolveProductionDeploy,
	waitForDeployedCommit,
} from "./deployPlan.ts";

type Environment = Record<string, string | undefined>;

export type DeployIo = {
	write: (text: string) => void;
	writeError: (text: string) => void;
};

const workerVariableNames = ["PUBLIC_APP_URL", "MAIL_SENDER_ADDRESS", "OPERATOR_EMAIL_ADDRESS"] as const;
const workerRequiredSecretNames = ["SECRET_ENCRYPTION_KEY"] as const;
const healthCheckAttempts = 12;
const healthCheckDelayMilliseconds = 10000;
const generatedConfigPath = ".deploy/wrangler.toml";

const hasValue = (environment: Environment, name: string): boolean => (environment[name] ?? "").trim() !== "";

const resolveProductionCommand = (environment: Environment, io: DeployIo): number => {
	try {
		resolveProductionDeploy({ eventName: environment.EVENT_NAME ?? "", confirmation: environment.DEPLOY_CONFIRMATION });
		return 0;
	} catch (error) {
		io.writeError(`${error instanceof Error ? error.message : String(error)}\n`);
		return 1;
	}
};

const checkInputsCommand = (environment: Environment, io: DeployIo): number => {
	const missing = missingDeployNames(environment);
	for (const name of missing) io.writeError(`Missing deploy input: ${name}\n`);
	return missing.length === 0 ? 0 : 1;
};

const renderConfigCommand = (path: string | undefined, environment: Environment, io: DeployIo): number => {
	if (!path) {
		io.writeError("render-config needs the output path.\n");
		return 2;
	}
	try {
		const vars: Record<string, string> = {};
		for (const name of workerVariableNames) vars[name] = environment[name] ?? "";
		for (const name of optionalVariableNames) if (hasValue(environment, name)) vars[name] = environment[name] ?? "";
		const text = renderWranglerConfig({
			workerName: environment.WORKER_NAME ?? "",
			accountId: environment.CLOUDFLARE_ACCOUNT_ID ?? "",
			d1DatabaseName: environment.D1_DATABASE_NAME ?? "",
			d1DatabaseId: environment.D1_DATABASE_ID ?? "",
			gitCommit: environment.GITHUB_SHA ?? "",
			vars,
		});
		mkdirSync(dirname(path), { recursive: true });
		writeFileSync(path, text, { mode: 0o600 });
		return 0;
	} catch (error) {
		io.writeError(`${error instanceof Error ? error.message : String(error)}\n`);
		return 1;
	}
};

const putSecretsCommand = (configPath: string | undefined, environment: Environment, io: DeployIo): number => {
	if (!configPath) {
		io.writeError("put-secrets needs the rendered configuration path.\n");
		return 2;
	}
	for (const name of [...workerRequiredSecretNames, ...optionalSecretNames]) {
		if (!hasValue(environment, name)) {
			if ((workerRequiredSecretNames as readonly string[]).includes(name)) {
				io.writeError(`Missing deploy input: ${name}\n`);
				return 1;
			}
			continue;
		}
		const result = spawnSync("npx", ["wrangler", "secret", "put", name, "--config", configPath], {
			input: environment[name],
			stdio: ["pipe", "inherit", "inherit"],
		});
		if (result.status !== 0) {
			io.writeError(`wrangler secret put ${name} failed with exit status ${result.status}.\n`);
			return 1;
		}
	}
	return 0;
};

const verifyCommitCommand = async (environment: Environment, io: DeployIo): Promise<number> => {
	const healthUrl = environment.WORKER_HEALTH_URL ?? "";
	if (!hasValue(environment, "WORKER_HEALTH_URL")) {
		io.writeError("Missing deploy input: WORKER_HEALTH_URL\n");
		return 1;
	}
	const expectedCommit = environment.GITHUB_SHA ?? "";
	try {
		assertCommitSha(expectedCommit);
		await waitForDeployedCommit({
			readCommitBody: async () => {
				const response = await fetch(healthUrl, { headers: { accept: "application/json" } });
				if (!response.ok) throw new Error(`HTTP ${response.status}`);
				return response.text();
			},
			expectedCommit,
			attempts: healthCheckAttempts,
			delayMilliseconds: healthCheckDelayMilliseconds,
			wait: (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)),
		});
		io.write(`The deployed version reports commit ${expectedCommit}.\n`);
		return 0;
	} catch (error) {
		io.writeError(`${error instanceof Error ? error.message : String(error)}\n`);
		return 1;
	}
};

const runWrangler = (wranglerArguments: string[], io: DeployIo): number => {
	const result = spawnSync("npx", ["wrangler", ...wranglerArguments], { stdio: "inherit" });
	if (result.status !== 0) io.writeError(`npx wrangler ${wranglerArguments[0]} ${wranglerArguments[1] ?? ""} failed with exit status ${result.status}.\n`);
	return result.status ?? 1;
};

const deployCommand = async (environment: Environment, io: DeployIo): Promise<number> => {
	const missing = missingDeployNames(environment);
	if (missing.length > 0) return checkInputsCommand(environment, io);
	if (renderConfigCommand(generatedConfigPath, environment, io) !== 0) return 1;
	const migrate = runWrangler(["d1", "migrations", "apply", environment.D1_DATABASE_NAME ?? "", "--remote", "--config", generatedConfigPath], io);
	if (migrate !== 0) return 1;
	const deploy = runWrangler(["deploy", "--config", generatedConfigPath], io);
	if (deploy !== 0) return 1;
	if (putSecretsCommand(generatedConfigPath, environment, io) !== 0) return 1;
	return verifyCommitCommand(environment, io);
};

export const runDeployCli = async (args: string[], environment: Environment, io: DeployIo): Promise<number> => {
	const [subcommand, argument] = args;
	switch (subcommand) {
		case "resolve-production":
			return resolveProductionCommand(environment, io);
		case "check-inputs":
			return checkInputsCommand(environment, io);
		case "render-config":
			return renderConfigCommand(argument, environment, io);
		case "put-secrets":
			return putSecretsCommand(argument, environment, io);
		case "verify-commit":
			return verifyCommitCommand(environment, io);
		case "deploy":
			return deployCommand(environment, io);
		default:
			io.writeError("Unknown subcommand. Use one of: resolve-production, check-inputs, render-config, put-secrets, verify-commit, deploy.\n");
			return 2;
	}
};
