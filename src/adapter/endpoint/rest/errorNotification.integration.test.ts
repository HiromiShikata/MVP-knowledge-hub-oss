import { createExecutionContext, env, waitOnExecutionContext } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { createRecordingSendEmail } from "../../mail/sendEmail.testSupport";
import { handleApiRequest } from "./index";

const failingDatabase = (database: D1Database) =>
	({
		prepare: (query: string) => {
			if (!query.includes("FROM sessions")) return database.prepare(query);
			const statement = {
				bind: () => statement,
				first: () => Promise.reject(new Error("database exploded password=hunter2")),
			};
			return statement;
		},
		batch: (statements: D1PreparedStatement[]) => database.batch(statements),
	}) as unknown as D1Database;

const unexpectedFailureRequest = () => new Request("https://test.invalid/api/tenants", { headers: { cookie: "session=abc123" } });

describe("unexpected error notification at the REST boundary", () => {
	it("keeps the 500 response unchanged and mails the operator for the first three occurrences of the day", async () => {
		const recording = createRecordingSendEmail();
		const environment = {
			DB: failingDatabase(env.DB),
			EMAIL: recording.binding,
			MAIL_SENDER_ADDRESS: "sender@example.test",
			OPERATOR_EMAIL_ADDRESS: "ops@example.test",
		};

		const first = createExecutionContext();
		const response = await handleApiRequest(unexpectedFailureRequest(), environment, first);
		await waitOnExecutionContext(first);
		expect(response.status).toBe(500);
		expect(await response.json()).toEqual({ error: "internal_error" });

		for (let attempt = 0; attempt < 3; attempt += 1) {
			const next = createExecutionContext();
			const again = await handleApiRequest(unexpectedFailureRequest(), environment, next);
			await waitOnExecutionContext(next);
			expect(again.status).toBe(500);
		}

		expect(recording.messages).toHaveLength(3);
		expect(JSON.stringify(recording.messages)).not.toContain("hunter2");
		expect(JSON.stringify(recording.messages)).not.toContain("abc123");
	});

	it("keeps the 500 response when the mail send itself fails", async () => {
		const recording = createRecordingSendEmail();
		recording.state.fail = true;
		const environment = {
			DB: failingDatabase(env.DB),
			EMAIL: recording.binding,
			MAIL_SENDER_ADDRESS: "sender@example.test",
			OPERATOR_EMAIL_ADDRESS: "ops@example.test",
		};

		const ctx = createExecutionContext();
		const response = await handleApiRequest(unexpectedFailureRequest(), environment, ctx);

		expect(response.status).toBe(500);
		await expect(waitOnExecutionContext(ctx)).resolves.toBeUndefined();
	});

	it("does not mail for a domain error such as an unauthenticated request", async () => {
		const recording = createRecordingSendEmail();
		const ctx = createExecutionContext();

		const response = await handleApiRequest(
			new Request("https://test.invalid/api/me"),
			{ DB: env.DB, EMAIL: recording.binding, MAIL_SENDER_ADDRESS: "sender@example.test", OPERATOR_EMAIL_ADDRESS: "ops@example.test" },
			ctx,
		);
		await waitOnExecutionContext(ctx);

		expect(response.status).toBe(401);
		expect(recording.messages).toHaveLength(0);
	});
});
