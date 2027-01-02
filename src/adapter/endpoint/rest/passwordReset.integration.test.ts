import { createExecutionContext, env, waitOnExecutionContext } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { validateApiResponse } from "../../../contract/api";
import { hashPassword } from "../../../domain/password/passwordHash";
import { hashSecretToken } from "../../../domain/password/secretToken";
import { createRecordingSendEmail } from "../../mail/sendEmail.testSupport";
import { jsonRequest, sessionCookie } from "./api.testSupport";
import { handleApiRequest } from "./index";
import type { LoginRateLimitEnvironment } from "./loginRateLimit";

const loginRateLimits = env as unknown as LoginRateLimitEnvironment;

const appOrigin = "https://app.example.com";
const oldPassword = "ExampleOnlyPassword!2026";
const newPassword = "NewExamplePassword!2026";
const createdAt = "2026-12-29T00:00:00.000Z";

const seedAccount = async (status: "active" | "invited" = "active") => {
	const id = crypto.randomUUID();
	const email = `reset-${id}@example.com`;
	const tenantId = `tenant-${id}`;
	await env.DB.batch([
		env.DB.prepare("INSERT INTO tenants (id,slug,name,website_url,status,notification_email,created_at) VALUES (?,?,?,NULL,'active',NULL,?)").bind(
			tenantId,
			`slug-${id}`,
			"サンプル株式会社",
			createdAt,
		),
		env.DB.prepare("INSERT INTO users (id,tenant_id,name,email,password_hash,is_super_admin,status,consented_at,created_at) VALUES (?,?,?,?,?,0,?,?,?)").bind(
			id,
			tenantId,
			"Reset user",
			email,
			status === "active" ? await hashPassword(oldPassword) : null,
			status,
			status === "active" ? createdAt : null,
			createdAt,
		),
	]);
	return { id, email, tenantId };
};

const environmentWith = (recording: ReturnType<typeof createRecordingSendEmail>) => ({
	DB: env.DB,
	EMAIL: recording.binding,
	MAIL_SENDER_ADDRESS: "sender@example.com",
	PUBLIC_APP_URL: appOrigin,
	PASSWORD_RESET_ENABLED: "true",
	LOGIN_ATTEMPT_BY_ADDRESS_AND_EMAIL_RATE_LIMIT: loginRateLimits.LOGIN_ATTEMPT_BY_ADDRESS_AND_EMAIL_RATE_LIMIT,
	LOGIN_ATTEMPT_BY_ADDRESS_RATE_LIMIT: loginRateLimits.LOGIN_ATTEMPT_BY_ADDRESS_RATE_LIMIT,
});

const callApi = async (recording: ReturnType<typeof createRecordingSendEmail>, path: string, method: string, body?: unknown, cookie?: string) => {
	const ctx = createExecutionContext();
	const response = await handleApiRequest(jsonRequest(path, method, body, cookie), environmentWith(recording), ctx);
	await waitOnExecutionContext(ctx);
	return response;
};

const tokenFromLastMail = (recording: ReturnType<typeof createRecordingSendEmail>) => {
	const text = recording.messages.at(-1)?.text ?? "";
	const match = text.match(/\/password-reset\/([0-9a-f]{64})/);
	if (!match) throw new Error("no reset link in the last mail");
	return match[1] ?? "";
};

describe("password reset at the REST boundary", () => {
	it("answers 202 for a registered address, mails one link, and stores only the hash of the token", async () => {
		const account = await seedAccount();
		const recording = createRecordingSendEmail();

		const response = await callApi(recording, "/api/password-reset-requests", "POST", { email: account.email });

		expect(response.status).toBe(202);
		const body = await response.json();
		expect(validateApiResponse("POST /api/password-reset-requests", body).ok).toBe(true);
		expect(recording.messages).toHaveLength(1);
		expect(recording.messages[0]?.to).toBe(account.email);
		const token = tokenFromLastMail(recording);
		const stored = await env.DB.prepare("SELECT * FROM password_resets WHERE user_id=?").bind(account.id).all<Record<string, unknown>>();
		expect(stored.results).toHaveLength(1);
		expect(stored.results[0]?.token_hash).toBe(await hashSecretToken(token));
		expect(JSON.stringify(stored.results)).not.toContain(token);
	});

	it("mails at most three links when requests for one account arrive at the same time", async () => {
		const account = await seedAccount();
		const recording = createRecordingSendEmail();

		const responses = await Promise.all(Array.from({ length: 5 }, () => callApi(recording, "/api/password-reset-requests", "POST", { email: account.email })));

		expect(responses.map((response) => response.status)).toEqual([202, 202, 202, 202, 202]);
		expect(recording.messages).toHaveLength(3);
		const stored = await env.DB.prepare("SELECT COUNT(*) AS count FROM password_resets WHERE user_id=?").bind(account.id).first<{ count: number }>();
		expect(stored?.count).toBe(3);
	});

	it("answers 404 and writes nothing for both reset routes while the feature is off", async () => {
		const account = await seedAccount();
		const recording = createRecordingSendEmail();
		const ctx = createExecutionContext();
		const off = { DB: env.DB, EMAIL: recording.binding, MAIL_SENDER_ADDRESS: "sender@example.com", PUBLIC_APP_URL: appOrigin };

		const request = await handleApiRequest(jsonRequest("/api/password-reset-requests", "POST", { email: account.email }), off, ctx);
		const completion = await handleApiRequest(jsonRequest("/api/password-resets/abc/completion", "POST", { password: newPassword }), off, ctx);
		await waitOnExecutionContext(ctx);

		expect(request.status).toBe(404);
		expect(completion.status).toBe(404);
		expect(recording.messages).toHaveLength(0);
		const stored = await env.DB.prepare("SELECT COUNT(*) AS count FROM password_resets WHERE user_id=?").bind(account.id).first<{ count: number }>();
		expect(stored?.count).toBe(0);
	});

	it("lets exactly one of five simultaneous completions of one link succeed and writes one audit log", async () => {
		const account = await seedAccount();
		const recording = createRecordingSendEmail();
		await callApi(recording, "/api/password-reset-requests", "POST", { email: account.email });
		const token = tokenFromLastMail(recording);

		const responses = await Promise.all(
			Array.from({ length: 5 }, () => callApi(recording, `/api/password-resets/${token}/completion`, "POST", { password: newPassword })),
		);

		expect(responses.map((response) => response.status).sort()).toEqual([204, 410, 410, 410, 410]);
		const audits = await env.DB.prepare("SELECT COUNT(*) AS count FROM audit_logs WHERE target_id=? AND action='password_reset.completed'")
			.bind(account.id)
			.first<{ count: number }>();
		expect(audits?.count).toBe(1);
	});

	it("answers the same 202 for an unregistered address and sends nothing", async () => {
		const recording = createRecordingSendEmail();

		const response = await callApi(recording, "/api/password-reset-requests", "POST", { email: `nobody-${crypto.randomUUID()}@example.com` });

		expect(response.status).toBe(202);
		expect(await response.json()).toEqual({ status: "accepted" });
		expect(recording.messages).toHaveLength(0);
	});

	it("answers 202 and sends nothing for an invited account that has not set a password", async () => {
		const account = await seedAccount("invited");
		const recording = createRecordingSendEmail();

		const response = await callApi(recording, "/api/password-reset-requests", "POST", { email: account.email });

		expect(response.status).toBe(202);
		expect(recording.messages).toHaveLength(0);
	});

	it("answers 202 when the mail delivery fails", async () => {
		const account = await seedAccount();
		const recording = createRecordingSendEmail();
		recording.state.fail = true;

		const response = await callApi(recording, "/api/password-reset-requests", "POST", { email: account.email });

		expect(response.status).toBe(202);
		expect(recording.messages).toHaveLength(0);
	});

	it("answers 202 and keeps the link unsent when no mail binding is configured", async () => {
		const account = await seedAccount();
		const ctx = createExecutionContext();
		const response = await handleApiRequest(
			jsonRequest("/api/password-reset-requests", "POST", { email: account.email }),
			{ DB: env.DB, MAIL_SENDER_ADDRESS: "sender@example.com", PUBLIC_APP_URL: appOrigin, PASSWORD_RESET_ENABLED: "true" },
			ctx,
		);
		await waitOnExecutionContext(ctx);

		expect(response.status).toBe(202);
		const stored = await env.DB.prepare("SELECT COUNT(*) AS count FROM password_resets WHERE user_id=?").bind(account.id).first<{ count: number }>();
		expect(stored?.count).toBe(1);
	});

	it("answers 400 for a malformed address", async () => {
		const recording = createRecordingSendEmail();

		const response = await callApi(recording, "/api/password-reset-requests", "POST", { email: "not-an-address" });

		expect(response.status).toBe(400);
		expect(await response.json()).toEqual({ error: "invalid_input" });
	});

	it("sets the new password, ends the existing session, and refuses the old password", async () => {
		const account = await seedAccount();
		const recording = createRecordingSendEmail();
		const login = await callApi(recording, "/api/sessions", "POST", { email: account.email, password: oldPassword });
		expect(login.status).toBe(201);
		const cookie = sessionCookie(login);
		await callApi(recording, "/api/password-reset-requests", "POST", { email: account.email });
		const token = tokenFromLastMail(recording);

		const completion = await callApi(recording, `/api/password-resets/${token}/completion`, "POST", { password: newPassword });

		expect(completion.status).toBe(204);
		expect((await callApi(recording, "/api/me", "GET", undefined, cookie)).status).toBe(401);
		expect((await callApi(recording, "/api/sessions", "POST", { email: account.email, password: oldPassword })).status).toBe(401);
		expect((await callApi(recording, "/api/sessions", "POST", { email: account.email, password: newPassword })).status).toBe(201);
	});

	it("answers 410 password_reset_used for a second use of the same link", async () => {
		const account = await seedAccount();
		const recording = createRecordingSendEmail();
		await callApi(recording, "/api/password-reset-requests", "POST", { email: account.email });
		const token = tokenFromLastMail(recording);
		await callApi(recording, `/api/password-resets/${token}/completion`, "POST", { password: newPassword });

		const again = await callApi(recording, `/api/password-resets/${token}/completion`, "POST", { password: newPassword });

		expect(again.status).toBe(410);
		expect(await again.json()).toEqual({ error: "password_reset_used" });
	});

	it("answers 410 password_reset_expired for a link whose hour has passed", async () => {
		const account = await seedAccount();
		const recording = createRecordingSendEmail();
		const token = "a".repeat(64);
		await env.DB.prepare("INSERT INTO password_resets (id,tenant_id,user_id,token_hash,expires_at,used_at,created_at) VALUES (?,?,?,?,?,NULL,?)")
			.bind(crypto.randomUUID(), account.tenantId, account.id, await hashSecretToken(token), "2026-12-29T00:30:00.000Z", createdAt)
			.run();

		const response = await callApi(recording, `/api/password-resets/${token}/completion`, "POST", { password: newPassword });

		expect(response.status).toBe(410);
		expect(await response.json()).toEqual({ error: "password_reset_expired" });
	});

	it("answers 404 password_reset_not_found for an unknown link", async () => {
		const recording = createRecordingSendEmail();

		const response = await callApi(recording, `/api/password-resets/${"b".repeat(64)}/completion`, "POST", { password: newPassword });

		expect(response.status).toBe(404);
		expect(await response.json()).toEqual({ error: "password_reset_not_found" });
	});

	it("answers 400 for a password shorter than the policy and keeps the link usable", async () => {
		const account = await seedAccount();
		const recording = createRecordingSendEmail();
		await callApi(recording, "/api/password-reset-requests", "POST", { email: account.email });
		const token = tokenFromLastMail(recording);

		const short = await callApi(recording, `/api/password-resets/${token}/completion`, "POST", { password: "short" });
		expect(short.status).toBe(400);
		expect(await short.json()).toEqual({ error: "invalid_input" });

		const accepted = await callApi(recording, `/api/password-resets/${token}/completion`, "POST", { password: newPassword });
		expect(accepted.status).toBe(204);
	});

	it("builds the reset link from PUBLIC_APP_URL", async () => {
		const account = await seedAccount();
		const recording = createRecordingSendEmail();
		const ctx = createExecutionContext();
		const response = await handleApiRequest(
			jsonRequest("/api/password-reset-requests", "POST", { email: account.email }),
			{ DB: env.DB, EMAIL: recording.binding, MAIL_SENDER_ADDRESS: "sender@example.com", PUBLIC_APP_URL: appOrigin, PASSWORD_RESET_ENABLED: "true" },
			ctx,
		);
		await waitOnExecutionContext(ctx);

		expect(response.status).toBe(202);
		expect(recording.messages).toHaveLength(1);
		expect(recording.messages[0]?.text).toContain(`${appOrigin}/password-reset/`);
	});

	it("keeps the link usable and the password unchanged when the password write fails", async () => {
		const account = await seedAccount();
		const recording = createRecordingSendEmail();
		await callApi(recording, "/api/password-reset-requests", "POST", { email: account.email });
		const token = tokenFromLastMail(recording);

		await env.DB.prepare("CREATE TRIGGER fail_password_write BEFORE UPDATE OF password_hash ON users BEGIN SELECT RAISE(ABORT, 'forced failure'); END").run();
		try {
			const failed = await callApi(recording, `/api/password-resets/${token}/completion`, "POST", { password: newPassword });
			expect(failed.status).not.toBe(204);
		} finally {
			await env.DB.prepare("DROP TRIGGER fail_password_write").run();
		}

		const stored = await env.DB.prepare("SELECT used_at FROM password_resets WHERE user_id=?").bind(account.id).first<{ used_at: string | null }>();
		expect(stored?.used_at).toBeNull();
		expect((await callApi(recording, "/api/sessions", "POST", { email: account.email, password: oldPassword })).status).toBe(201);
		const retry = await callApi(recording, `/api/password-resets/${token}/completion`, "POST", { password: newPassword });
		expect(retry.status).toBe(204);
	});
});
