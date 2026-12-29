import { createExecutionContext, env, waitOnExecutionContext } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { validateApiResponse } from "../../../contract/api";
import { hashPassword } from "../../../domain/password/passwordHash";
import { createRecordingSendEmail } from "../../mail/sendEmail.testSupport";
import { jsonRequest, login, responseJson, sessionCookie } from "./api.testSupport";
import { handleApiRequest } from "./index";

const password = "ExampleOnlyPassword!2026";
const companyName = "サンプル株式会社";
const createdAt = "2026-12-29T00:00:00.000Z";
const superAdminEmail = "super-admin@example.com";

const superAdminPasswordHash = await hashPassword(password);
await env.DB.prepare(
	"INSERT OR IGNORE INTO users (id,tenant_id,name,email,password_hash,is_super_admin,status,consented_at,created_at) VALUES ('sign-up-super-admin',NULL,'全体管理者',?,?,1,'active',NULL,?)",
)
	.bind(superAdminEmail, superAdminPasswordHash, createdAt)
	.run();

const uniqueEmail = () => `applicant-${crypto.randomUUID()}@example.com`;

const run = async (request: Request, recording: ReturnType<typeof createRecordingSendEmail>) => {
	const ctx = createExecutionContext();
	const response = await handleApiRequest(
		request,
		{
			DB: env.DB,
			EMAIL: recording.binding,
			MAIL_SENDER_ADDRESS: "sender@example.com",
			PUBLIC_BASE_URL: "https://app.example.com",
		},
		ctx,
	);
	await waitOnExecutionContext(ctx);
	return response;
};

const signUpBody = (email: string, overrides: Record<string, unknown> = {}) => ({
	companyName,
	name: "全体管理者",
	email,
	password,
	consent: true,
	termsVersion: "2026-12-29",
	...overrides,
});

const superAdminCookie = async () => {
	const { cookie } = await login(superAdminEmail, password);
	if (!cookie) throw new Error("super admin login failed");
	return cookie;
};

const setSignUpOpen = async (isOpen: boolean, recording: ReturnType<typeof createRecordingSendEmail>) => {
	const cookie = await superAdminCookie();
	const response = await run(jsonRequest("/api/sign-up-settings", "PUT", { isOpen }, cookie), recording);
	expect(response.status).toBe(200);
	return cookie;
};

const tokenFrom = (text: string) => {
	const match = text.match(/sign-up\/confirm\/([0-9a-f]{64})/);
	if (!match?.[1]) throw new Error("no confirmation link");
	return match[1];
};

describe("sign-up REST endpoints", () => {
	it("answers 403 and sends no mail while sign-up is closed by default", async () => {
		const recording = createRecordingSendEmail();
		const response = await run(jsonRequest("/api/sign-ups", "POST", signUpBody(uniqueEmail())), recording);
		expect(response.status).toBe(403);
		expect(await responseJson<{ error: string }>(response)).toEqual({ error: "sign_up_closed" });
		expect(recording.messages).toHaveLength(0);
	});

	it("sends one confirmation mail for an open sign-up, then creates the tenant and Owner once from the link", async () => {
		const recording = createRecordingSendEmail();
		await setSignUpOpen(true, recording);
		const email = uniqueEmail();

		const accepted = await run(jsonRequest("/api/sign-ups", "POST", signUpBody(email)), recording);
		expect(accepted.status).toBe(202);
		expect(validateApiResponse("POST /api/sign-ups", await responseJson<unknown>(accepted))).toEqual({ ok: true, errors: [] });
		expect(recording.messages).toHaveLength(1);
		expect(recording.messages[0]?.to).toBe(email);
		const token = tokenFrom(recording.messages[0]?.text ?? "");

		const confirmed = await run(jsonRequest(`/api/sign-up-confirmations/${token}`, "POST", {}), recording);
		expect(confirmed.status).toBe(201);
		const body = await responseJson<{ tenant: { id: string; name: string } }>(confirmed);
		expect(validateApiResponse("POST /api/sign-up-confirmations/{token}", body)).toEqual({ ok: true, errors: [] });
		expect(body.tenant.name).toBe(companyName);

		expect((await login(email, password)).response.status).toBe(201);
		const owner = await env.DB.prepare("SELECT r.is_owner FROM user_roles ur JOIN roles r ON r.id=ur.role_id JOIN users u ON u.id=ur.user_id WHERE u.email=?")
			.bind(email)
			.first<{ is_owner: number }>();
		expect(owner?.is_owner).toBe(1);
		const audit = await env.DB.prepare("SELECT tenant_id,action FROM audit_logs WHERE tenant_id=? AND action='tenant.created'")
			.bind(body.tenant.id)
			.first<{ tenant_id: string; action: string }>();
		expect(audit).toEqual({ tenant_id: body.tenant.id, action: "tenant.created" });

		const again = await run(jsonRequest(`/api/sign-up-confirmations/${token}`, "POST", {}), recording);
		expect(again.status).toBe(410);
		expect(await responseJson<{ error: string }>(again)).toEqual({ error: "sign_up_used" });
	});

	it("answers 404 for an unknown confirmation token", async () => {
		const recording = createRecordingSendEmail();
		const response = await run(jsonRequest(`/api/sign-up-confirmations/${"0".repeat(64)}`, "POST", {}), recording);
		expect(response.status).toBe(404);
		expect(await responseJson<{ error: string }>(response)).toEqual({ error: "sign_up_not_found" });
	});

	it("rejects a request without consent with 400 and stores nothing", async () => {
		const recording = createRecordingSendEmail();
		await setSignUpOpen(true, recording);
		const email = uniqueEmail();
		const response = await run(jsonRequest("/api/sign-ups", "POST", signUpBody(email, { consent: false })), recording);
		expect(response.status).toBe(400);
		expect(await responseJson<{ error: string }>(response)).toEqual({ error: "invalid_input" });
		const stored = await env.DB.prepare("SELECT count(*) AS total FROM sign_up_requests WHERE email=?").bind(email).first<{ total: number }>();
		expect(stored?.total).toBe(0);
		expect(recording.messages).toHaveLength(0);
	});

	it("answers 202 the same for a registered email and sends a notice without a confirmation link", async () => {
		const recording = createRecordingSendEmail();
		await setSignUpOpen(true, recording);
		const email = uniqueEmail();
		await env.DB.prepare(
			"INSERT INTO users (id,tenant_id,name,email,password_hash,is_super_admin,status,consented_at,created_at) VALUES (?,NULL,'既存',?,NULL,0,'active',NULL,?)",
		)
			.bind(`registered-${crypto.randomUUID()}`, email, createdAt)
			.run();

		const response = await run(jsonRequest("/api/sign-ups", "POST", signUpBody(email)), recording);
		expect(response.status).toBe(202);
		expect(await responseJson<unknown>(response)).toEqual({ status: "accepted" });
		expect(recording.messages).toHaveLength(1);
		expect(recording.messages[0]?.text).not.toMatch(/sign-up\/confirm/);
		const stored = await env.DB.prepare("SELECT count(*) AS total FROM sign_up_requests WHERE email=?").bind(email).first<{ total: number }>();
		expect(stored?.total).toBe(0);
	});

	it("lets only a super admin read and change the setting, and audits the change without a tenant", async () => {
		const recording = createRecordingSendEmail();
		const cookie = await setSignUpOpen(true, recording);
		const read = await run(jsonRequest("/api/sign-up-settings", "GET", undefined, cookie), recording);
		expect(validateApiResponse("GET /api/sign-up-settings", await responseJson<unknown>(read))).toEqual({ ok: true, errors: [] });
		const audit = await env.DB.prepare(
			"SELECT action,tenant_id FROM audit_logs WHERE action='sign_up.opened' AND tenant_id IS NULL ORDER BY created_at DESC LIMIT 1",
		).first<{
			action: string;
			tenant_id: string | null;
		}>();
		expect(audit).toEqual({ action: "sign_up.opened", tenant_id: null });

		const ordinaryEmail = uniqueEmail();
		await env.DB.prepare(
			"INSERT INTO users (id,tenant_id,name,email,password_hash,is_super_admin,status,consented_at,created_at) VALUES (?,NULL,'一般',?,?,0,'active',NULL,?)",
		)
			.bind(`ordinary-${crypto.randomUUID()}`, ordinaryEmail, await hashPassword(password), createdAt)
			.run();
		const ordinary = await login(ordinaryEmail, password);
		const forbidden = await run(jsonRequest("/api/sign-up-settings", "PUT", { isOpen: false }, sessionCookie(ordinary.response)), recording);
		expect(forbidden.status).toBe(403);
	});

	it("builds the confirmation link from PUBLIC_APP_URL", async () => {
		const recording = createRecordingSendEmail();
		await setSignUpOpen(true, recording);
		const ctx = createExecutionContext();
		const response = await handleApiRequest(
			jsonRequest("/api/sign-ups", "POST", signUpBody(uniqueEmail())),
			{ DB: env.DB, EMAIL: recording.binding, MAIL_SENDER_ADDRESS: "sender@example.com", PUBLIC_APP_URL: "https://app.example.com" },
			ctx,
		);
		await waitOnExecutionContext(ctx);

		expect(response.status).toBe(202);
		expect(recording.messages).toHaveLength(1);
		expect(recording.messages[0]?.text).toContain("https://app.example.com/sign-up/confirm/");
	});
});
