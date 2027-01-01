import { describe, expect, it } from "vitest";
import {
	assertCommitSha,
	isDeployedCommit,
	missingDeployNames,
	renderWranglerConfig,
	requiredDeployNames,
	resolveProductionDeploy,
	waitForDeployedCommit,
} from "./deployPlan.ts";

const commit = "0123456789abcdef0123456789abcdef01234567";
const otherCommit = "89abcdef0123456789abcdef0123456789abcdef";

describe("resolveProductionDeploy", () => {
	it.each([
		{ name: "no confirmation", eventName: "workflow_dispatch", confirmation: undefined, ref: "refs/heads/main" },
		{ name: "empty confirmation", eventName: "workflow_dispatch", confirmation: "", ref: "refs/heads/main" },
		{ name: "staging as confirmation", eventName: "workflow_dispatch", confirmation: "staging", ref: "refs/heads/main" },
		{ name: "capitalised confirmation", eventName: "workflow_dispatch", confirmation: "Production", ref: "refs/heads/main" },
		{ name: "confirmation with a leading space", eventName: "workflow_dispatch", confirmation: " production", ref: "refs/heads/main" },
		{ name: "correct confirmation from a push event", eventName: "push", confirmation: "production", ref: "refs/heads/main" },
		{ name: "correct confirmation from a pull request event", eventName: "pull_request", confirmation: "production", ref: "refs/heads/main" },
		{ name: "no event name", eventName: "", confirmation: "production", ref: "refs/heads/main" },
		{ name: "a feature branch ref", eventName: "workflow_dispatch", confirmation: "production", ref: "refs/heads/feature-branch" },
		{ name: "a tag ref", eventName: "workflow_dispatch", confirmation: "production", ref: "refs/tags/v1" },
		{ name: "an empty ref", eventName: "workflow_dispatch", confirmation: "production", ref: "" },
	])("rejects $name", ({ eventName, confirmation, ref }) => {
		expect(() => resolveProductionDeploy({ eventName, confirmation, ref })).toThrow();
	});

	it("accepts only the typed production confirmation from a manual dispatch", () => {
		expect(resolveProductionDeploy({ eventName: "workflow_dispatch", confirmation: "production", ref: "refs/heads/main" })).toBe("production");
	});
});

describe("missingDeployNames", () => {
	const completeEnvironment = Object.fromEntries(requiredDeployNames.map((name) => [name, `value-of-${name}`]));

	it("reports nothing when every required name has a value", () => {
		expect(missingDeployNames(completeEnvironment)).toEqual([]);
	});

	it("reports every required name when the environment is empty", () => {
		expect(missingDeployNames({})).toEqual([...requiredDeployNames]);
	});

	it.each([
		{ name: "absent value", value: undefined },
		{ name: "empty value", value: "" },
		{ name: "blank value", value: "   " },
	])("reports a name whose value is $name", ({ value }) => {
		expect(missingDeployNames({ ...completeEnvironment, D1_DATABASE_ID: value })).toEqual(["D1_DATABASE_ID"]);
	});
});

describe("assertCommitSha", () => {
	it.each([
		{ name: "a full lowercase sha", value: commit, valid: true },
		{ name: "the local placeholder", value: "local", valid: false },
		{ name: "an abbreviated sha", value: "0123456", valid: false },
		{ name: "an uppercase sha", value: commit.toUpperCase(), valid: false },
		{ name: "an empty value", value: "", valid: false },
	])("accepts or rejects $name", ({ value, valid }) => {
		if (valid) {
			expect(() => assertCommitSha(value)).not.toThrow();
		} else {
			expect(() => assertCommitSha(value)).toThrow();
		}
	});
});

describe("renderWranglerConfig", () => {
	it("renders the deployment configuration from the given values", () => {
		const rendered = renderWranglerConfig({
			workerName: "example-worker",
			accountId: "account-example",
			d1DatabaseName: "example-db",
			d1DatabaseId: "database-example",
			gitCommit: commit,
			vars: { MAIL_SENDER_ADDRESS: "sender@example.com", PAID_ACCESS_GATE: "enabled" },
		});

		expect(rendered).toBe(
			[
				'name = "example-worker"',
				'main = "../src/index.ts"',
				'compatibility_date = "2026-08-22"',
				'account_id = "account-example"',
				"workers_dev = true",
				"",
				"[vars]",
				`GIT_COMMIT = "${commit}"`,
				'MAIL_SENDER_ADDRESS = "sender@example.com"',
				'PAID_ACCESS_GATE = "enabled"',
				"",
				"[[d1_databases]]",
				'binding = "DB"',
				'database_name = "example-db"',
				'database_id = "database-example"',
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
			].join("\n"),
		);
	});

	it("refuses to render a configuration whose commit is not a full sha", () => {
		expect(() =>
			renderWranglerConfig({
				workerName: "example-worker",
				accountId: "account-example",
				d1DatabaseName: "example-db",
				d1DatabaseId: "database-example",
				gitCommit: "local",
				vars: {},
			}),
		).toThrow();
	});
});

describe("isDeployedCommit", () => {
	it.each([
		{ name: "the deployed commit", body: JSON.stringify({ commit }), expected: true },
		{ name: "another commit", body: JSON.stringify({ commit: otherCommit }), expected: false },
		{ name: "the placeholder the code falls back to", body: JSON.stringify({ commit: "local" }), expected: false },
		{ name: "a body without the commit field", body: JSON.stringify({}), expected: false },
		{ name: "a body that is not JSON", body: "<html>", expected: false },
		{ name: "a JSON null", body: "null", expected: false },
	])("returns $expected for $name", ({ body, expected }) => {
		expect(isDeployedCommit(body, commit)).toBe(expected);
	});
});

describe("waitForDeployedCommit", () => {
	const noWait = async () => {};

	it("returns once a later read reports the expected commit", async () => {
		const bodies = [JSON.stringify({ commit: otherCommit }), JSON.stringify({ commit })];
		const reads: string[] = [];

		await waitForDeployedCommit({
			readCommitBody: async () => {
				const body = bodies.shift() ?? "";
				reads.push(body);
				return body;
			},
			expectedCommit: commit,
			attempts: 5,
			delayMilliseconds: 0,
			wait: noWait,
		});

		expect(reads).toHaveLength(2);
	});

	it("keeps polling after a read fails and succeeds on the next read", async () => {
		let calls = 0;

		await waitForDeployedCommit({
			readCommitBody: async () => {
				calls += 1;
				if (calls === 1) throw new Error("connection reset");
				return JSON.stringify({ commit });
			},
			expectedCommit: commit,
			attempts: 3,
			delayMilliseconds: 0,
			wait: noWait,
		});

		expect(calls).toBe(2);
	});

	it("fails with the last observed commit after the final attempt", async () => {
		await expect(
			waitForDeployedCommit({
				readCommitBody: async () => JSON.stringify({ commit: otherCommit }),
				expectedCommit: commit,
				attempts: 3,
				delayMilliseconds: 0,
				wait: noWait,
			}),
		).rejects.toThrow(otherCommit);
	});

	it("waits between attempts and never waits after the last one", async () => {
		const waits: number[] = [];

		await expect(
			waitForDeployedCommit({
				readCommitBody: async () => JSON.stringify({}),
				expectedCommit: commit,
				attempts: 3,
				delayMilliseconds: 15000,
				wait: async (milliseconds) => {
					waits.push(milliseconds);
				},
			}),
		).rejects.toThrow();

		expect(waits).toEqual([15000, 15000]);
	});
});
