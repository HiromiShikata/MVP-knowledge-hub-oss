import { describe, expect, it } from "vitest";
import { runCreateSuperAdmin } from "./createSuperAdmin";

const credentials = {
	SUPERADMIN_EMAIL: "admin@example.com",
	SUPERADMIN_NAME: "Admin",
	SUPERADMIN_PASSWORD: "a secure password",
};

describe("create super admin script", () => {
	it.each([
		{ name: "no environment argument", arguments: [] },
		{ name: "empty environment", arguments: ["--env="] },
		{ name: "unknown environment", arguments: ["--env=staging"] },
	])("rejects and writes nothing for $name", async ({ arguments: scriptArguments }) => {
		const executions: string[][] = [];

		await expect(runCreateSuperAdmin(scriptArguments, (commandArguments) => executions.push(commandArguments), credentials)).rejects.toThrow();

		expect(executions).toEqual([]);
	});

	it.each([
		{ name: "local environment as separate argument", arguments: ["--env", "local"] },
		{ name: "local environment as inline value", arguments: ["--env=local"] },
		{ name: "misspelled production environment", arguments: ["--env=prodution"] },
		{ name: "misspelled production environment as separate argument", arguments: ["--env", "prodution"] },
	])("rejects and writes nothing for $name", async ({ arguments: scriptArguments }) => {
		const executions: string[][] = [];

		await expect(runCreateSuperAdmin(scriptArguments, (commandArguments) => executions.push(commandArguments), credentials)).rejects.toThrow();

		expect(executions).toEqual([]);
	});

	it("performs exactly one production super admin insert when production is explicit", async () => {
		const executions: string[][] = [];

		await runCreateSuperAdmin(["--env=production"], (commandArguments) => executions.push(commandArguments), credentials);

		expect(executions).toHaveLength(1);
		expect(executions[0]).toEqual(expect.arrayContaining(["wrangler", "d1", "execute", "mvp-knowledge-hub", "--remote"]));
		expect(executions[0]?.filter((argument) => argument.startsWith("INSERT INTO users"))).toHaveLength(1);
	});
});
