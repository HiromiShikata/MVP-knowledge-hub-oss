import { createExecutionContext, env, waitOnExecutionContext } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { hashPassword } from "../../../domain/password/passwordHash";
import { timeStepAt, totpCode } from "../../../domain/password/totp";
import { createRecordingSendEmail } from "../../mail/sendEmail.testSupport";
import { jsonRequest, responseJson, sessionCookie } from "./api.testSupport";
import { handleApiRequest } from "./index";
import type { LoginRateLimitEnvironment } from "./loginRateLimit";

const loginRateLimits = env as unknown as LoginRateLimitEnvironment;

const appOrigin = "https://app.example.com";
const oldPassword = "ExampleOnlyPassword!2026";
const newPassword = "NewExamplePassword!2026";
const createdAt = "2026-12-29T00:00:00.000Z";
const secretEncryptionKey = btoa(String.fromCharCode(...new Uint8Array(32).fill(7)));

const seedAccount = async () => {
	const id = crypto.randomUUID();
	const email = `reset-2fa-${id}@example.com`;
	const tenantId = `tenant-${id}`;
	await env.DB.batch([
		env.DB.prepare("INSERT INTO tenants (id,slug,name,website_url,status,notification_email,created_at) VALUES (?,?,?,NULL,'active',NULL,?)").bind(
			tenantId,
			`slug-${id}`,
			"サンプル株式会社",
			createdAt,
		),
		env.DB.prepare(
			"INSERT INTO users (id,tenant_id,name,email,password_hash,is_super_admin,status,consented_at,created_at) VALUES (?,?,?,?,?,0,'active',?,?)",
		).bind(id, tenantId, "Reset two-factor user", email, await hashPassword(oldPassword), createdAt, createdAt),
	]);
	return { id, email };
};

const recordingEnvironment = (recording: ReturnType<typeof createRecordingSendEmail>) => ({
	DB: env.DB,
	EMAIL: recording.binding,
	MAIL_SENDER_ADDRESS: "sender@example.com",
	PUBLIC_APP_URL: appOrigin,
	PASSWORD_RESET_ENABLED: "true",
	LOGIN_ATTEMPT_BY_ADDRESS_AND_EMAIL_RATE_LIMIT: loginRateLimits.LOGIN_ATTEMPT_BY_ADDRESS_AND_EMAIL_RATE_LIMIT,
	LOGIN_ATTEMPT_BY_ADDRESS_RATE_LIMIT: loginRateLimits.LOGIN_ATTEMPT_BY_ADDRESS_RATE_LIMIT,
	SECRET_ENCRYPTION_KEY: secretEncryptionKey,
});

const callApi = async (recording: ReturnType<typeof createRecordingSendEmail>, path: string, method: string, body?: unknown, cookie?: string) => {
	const ctx = createExecutionContext();
	const response = await handleApiRequest(jsonRequest(path, method, body, cookie), recordingEnvironment(recording), ctx);
	await waitOnExecutionContext(ctx);
	return response;
};

const tokenFromLastMail = (recording: ReturnType<typeof createRecordingSendEmail>) => {
	const text = recording.messages.at(-1)?.text ?? "";
	const match = text.match(/\/password-reset\/([0-9a-f]{64})/);
	if (!match) throw new Error("no reset link in the last mail");
	return match[1] ?? "";
};

describe("password reset with two-factor authentication enabled", () => {
	it("keeps the second factor after a reset, so the next login with the new password still asks for it", async () => {
		const account = await seedAccount();
		const recording = createRecordingSendEmail();
		const firstLogin = await callApi(recording, "/api/sessions", "POST", { email: account.email, password: oldPassword });
		expect(firstLogin.status).toBe(201);
		const cookie = sessionCookie(firstLogin);
		const enrollment = await callApi(recording, "/api/me/two-factor/enrollment", "POST", {}, cookie);
		expect(enrollment.status).toBe(201);
		const enrolled = await responseJson<{ secret: string }>(enrollment);
		const confirmation = await callApi(
			recording,
			"/api/me/two-factor/enrollment/confirmation",
			"POST",
			{ code: await totpCode(enrolled.secret, timeStepAt(new Date())) },
			cookie,
		);
		expect(confirmation.status).toBe(201);
		const backupCodes = (await responseJson<{ backupCodes: string[] }>(confirmation)).backupCodes;

		await callApi(recording, "/api/password-reset-requests", "POST", { email: account.email });
		const completion = await callApi(recording, `/api/password-resets/${tokenFromLastMail(recording)}/completion`, "POST", { password: newPassword });
		expect(completion.status).toBe(204);

		const loginAfterReset = await callApi(recording, "/api/sessions", "POST", { email: account.email, password: newPassword });
		expect(loginAfterReset.status).toBe(200);
		expect(loginAfterReset.headers.get("set-cookie")).toBeNull();
		const challenge = await responseJson<{ secondFactorRequired: boolean; challengeToken: string }>(loginAfterReset);
		expect(challenge.secondFactorRequired).toBe(true);

		const secondFactor = await callApi(recording, "/api/sessions/second-factor", "POST", {
			challengeToken: challenge.challengeToken,
			code: backupCodes[0],
		});
		expect(secondFactor.status).toBe(201);
		expect(secondFactor.headers.get("set-cookie")).not.toBeNull();
	});
});
