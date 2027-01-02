import { env, SELF } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import { hashPassword } from "../../../domain/password/passwordHash";
import { timeStepAt, totpCode } from "../../../domain/password/totp";
import { jsonRequest, login, responseJson, sessionCookie } from "./api.testSupport";

const tenantPath = "/api/tenants/tenant-example";
const unenrolledOwnerEmail = "owner@example.com";
const unenrolledOwnerPassword = "ExampleOnlyPassword!2026";
const enrolledOwnerId = "enrolled-owner-user";
const enrolledOwnerEmail = "enrolled-owner@example.com";
const enrolledOwnerPassword = "ExampleOnlyEnrolledOwner!2026";
const createdAt = "2026-12-26T00:00:00.000Z";

let unenrolledOwnerCookie: string;
let enrolledOwnerCookie: string;

beforeAll(async () => {
	// Paid access gate: left at the config default ("enabled", the value the neighbouring
	// integration tests use). The seeded tenant has an active subscription, so the gate admits it.
	const passwordHash = await hashPassword(enrolledOwnerPassword);
	await env.DB.batch([
		env.DB.prepare(
			"INSERT INTO users (id,tenant_id,name,email,password_hash,is_super_admin,status,consented_at,created_at) VALUES (?,?,?,?,?,?,'active',?,?)",
		).bind(enrolledOwnerId, "tenant-example", "設定済みの所有者", enrolledOwnerEmail, passwordHash, 0, createdAt, createdAt),
		env.DB.prepare("INSERT INTO user_roles (user_id,role_id) VALUES (?,?)").bind(enrolledOwnerId, "owner-role"),
	]);

	// Enroll the second owner while the tenant does not yet require two-factor authentication.
	const enrolledLogin = await login(enrolledOwnerEmail, enrolledOwnerPassword);
	expect(enrolledLogin.response.status).toBe(201);
	enrolledOwnerCookie = sessionCookie(enrolledLogin.response);
	const enrollment = await SELF.fetch(jsonRequest("/api/me/two-factor/enrollment", "POST", {}, enrolledOwnerCookie));
	expect(enrollment.status).toBe(201);
	const { secret } = await responseJson<{ secret: string }>(enrollment);
	const confirmation = await SELF.fetch(
		jsonRequest("/api/me/two-factor/enrollment/confirmation", "POST", { code: await totpCode(secret, timeStepAt(new Date())) }, enrolledOwnerCookie),
	);
	expect(confirmation.status).toBe(201);

	// The unenrolled owner signs in before the policy change, and the tenant then requires two-factor authentication.
	const unenrolledLogin = await login(unenrolledOwnerEmail, unenrolledOwnerPassword);
	expect(unenrolledLogin.response.status).toBe(201);
	unenrolledOwnerCookie = sessionCookie(unenrolledLogin.response);
	const policy = await SELF.fetch(jsonRequest(`${tenantPath}/two-factor-policy`, "PUT", { required: true }, enrolledOwnerCookie));
	expect(policy.status).toBe(200);
});

describe("two-factor setup gate on billing routes", () => {
	it("rejects setup-gated billing routes with two_factor_setup_required and keeps the setup path open for an owner who has not enrolled", async () => {
		const cases = [
			{ method: "GET", path: `${tenantPath}/billing`, expected: { status: 403, error: "two_factor_setup_required" } },
			{ method: "POST", path: `${tenantPath}/billing/customer-portal-sessions`, expected: { status: 403, error: "two_factor_setup_required" } },
			{ method: "GET", path: "/api/me/two-factor", expected: { status: 200 } },
			{ method: "GET", path: "/api/me", expected: { status: 200 } },
		];
		const observed: { method: string; path: string; status: number; error: string | undefined }[] = [];
		for (const { method, path } of cases) {
			const response = await SELF.fetch(jsonRequest(path, method, undefined, unenrolledOwnerCookie));
			const body = (await response.json()) as { error?: string };
			observed.push({ method, path, status: response.status, error: body.error });
		}
		expect(observed).toEqual(cases.map(({ method, path, expected }) => ({ method, path, ...expected })));
	});

	it("does not reject billing status with two_factor_setup_required for an owner who has enrolled", async () => {
		const response = await SELF.fetch(jsonRequest(`${tenantPath}/billing`, "GET", undefined, enrolledOwnerCookie));
		const body = (await response.json()) as { error?: string };
		expect(body.error).not.toBe("two_factor_setup_required");
		expect(response.status).toBe(200);
	});
});
