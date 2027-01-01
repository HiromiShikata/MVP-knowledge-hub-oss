export const productionConfirmation = "production";

export const requiredVariableNames = [
	"CLOUDFLARE_ACCOUNT_ID",
	"WORKER_NAME",
	"D1_DATABASE_NAME",
	"D1_DATABASE_ID",
	"PUBLIC_APP_URL",
	"WORKER_HEALTH_URL",
	"MAIL_SENDER_ADDRESS",
	"OPERATOR_EMAIL_ADDRESS",
] as const;

export const requiredSecretNames = ["CLOUDFLARE_API_TOKEN", "SECRET_ENCRYPTION_KEY"] as const;

export const optionalVariableNames = ["PAID_ACCESS_GATE", "PASSWORD_RESET_ENABLED", "CONTRACT_END_ENABLED"] as const;

export const optionalSecretNames = ["STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET"] as const;

export const requiredDeployNames: readonly string[] = [...requiredVariableNames, ...requiredSecretNames];

export const resolveProductionDeploy = (input: { eventName: string; ref: string; confirmation: string | undefined }): "production" => {
	if (input.eventName !== "workflow_dispatch") {
		throw new Error(`Production deploy runs only from workflow_dispatch, not from "${input.eventName}".`);
	}
	if (input.ref !== "refs/heads/main") {
		throw new Error(`Production deploy runs only from the main branch, not from "${input.ref}".`);
	}
	if (input.confirmation !== productionConfirmation) {
		throw new Error('Production deploy needs the input confirmation typed exactly as "production".');
	}
	return "production";
};

export const missingDeployNames = (environment: Record<string, string | undefined>): string[] =>
	requiredDeployNames.filter((name) => (environment[name] ?? "").trim() === "");

export const assertCommitSha = (value: string): void => {
	if (!/^[0-9a-f]{40}$/.test(value)) {
		throw new Error(`GITHUB_SHA must be a full lowercase commit SHA, got "${value}".`);
	}
};

export type WranglerConfigValues = {
	workerName: string;
	accountId: string;
	d1DatabaseName: string;
	d1DatabaseId: string;
	gitCommit: string;
	vars: Record<string, string>;
};

const tomlString = (value: string): string => JSON.stringify(value);

export const renderWranglerConfig = (values: WranglerConfigValues): string => {
	assertCommitSha(values.gitCommit);
	const varLines = [`GIT_COMMIT = ${tomlString(values.gitCommit)}`, ...Object.entries(values.vars).map(([name, value]) => `${name} = ${tomlString(value)}`)];
	return [
		`name = ${tomlString(values.workerName)}`,
		'main = "../src/index.ts"',
		'compatibility_date = "2026-08-22"',
		`account_id = ${tomlString(values.accountId)}`,
		"workers_dev = true",
		"",
		"[vars]",
		...varLines,
		"",
		"[[d1_databases]]",
		'binding = "DB"',
		`database_name = ${tomlString(values.d1DatabaseName)}`,
		`database_id = ${tomlString(values.d1DatabaseId)}`,
		'migrations_dir = "../migrations"',
		"",
		"[[send_email]]",
		'name = "EMAIL"',
		"",
		"[triggers]",
		'crons = ["5 0 * * *"]',
		"",
		"[ai]",
		'binding = "AI"',
		"",
	].join("\n");
};

export const isDeployedCommit = (body: string, expectedCommit: string): boolean => {
	try {
		const parsed: unknown = JSON.parse(body);
		return typeof parsed === "object" && parsed !== null && "commit" in parsed && parsed.commit === expectedCommit;
	} catch {
		return false;
	}
};

export const waitForDeployedCommit = async (input: {
	readCommitBody: () => Promise<string>;
	expectedCommit: string;
	attempts: number;
	delayMilliseconds: number;
	wait: (milliseconds: number) => Promise<void>;
}): Promise<void> => {
	let lastObservation = "no response yet";
	for (let attempt = 1; attempt <= input.attempts; attempt += 1) {
		try {
			const body = await input.readCommitBody();
			if (isDeployedCommit(body, input.expectedCommit)) return;
			lastObservation = body;
		} catch (error) {
			lastObservation = `read failed: ${error instanceof Error ? error.message : String(error)}`;
		}
		if (attempt < input.attempts) await input.wait(input.delayMilliseconds);
	}
	throw new Error(`Deployed commit did not become ${input.expectedCommit} after ${input.attempts} attempts. Last observation: ${lastObservation}`);
};
