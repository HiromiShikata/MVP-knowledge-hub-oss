import { env, SELF } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import { timeStepAt, totpCode } from "../../../domain/password/totp";
import { jsonRequest, responseJson, sessionCookie } from "./api.testSupport";

const tenantPath = "/api/tenants/tenant-example";
const ownerEmail = "owner@example.com";
const memberEmail = "member@example.com";
const ownerPassword = "ExampleOnlyPassword!2026";
const memberPassword = "ExampleOnlyMemberPassword!2026";

const passwordLogin = (email: string, password: string) => SELF.fetch(jsonRequest("/api/sessions", "POST", { email, password }));
const ownerLogin = () => passwordLogin(ownerEmail, ownerPassword);
const memberLogin = () => passwordLogin(memberEmail, memberPassword);
const challengeOf = async (response: Response) => (await responseJson<{ challengeToken: string }>(response)).challengeToken;
const completeLogin = (challengeToken: string, code: string) => SELF.fetch(jsonRequest("/api/sessions/second-factor", "POST", { challengeToken, code }));

const enrollMember = async () => {
	const cookie = sessionCookie(await memberLogin());
	const enrollment = await SELF.fetch(jsonRequest("/api/me/two-factor/enrollment", "POST", {}, cookie));
	expect(enrollment.status).toBe(201);
	const enrolled = await responseJson<{ secret: string }>(enrollment);
	const confirmation = await SELF.fetch(
		jsonRequest("/api/me/two-factor/enrollment/confirmation", "POST", { code: await totpCode(enrolled.secret, timeStepAt(new Date())) }, cookie),
	);
	expect(confirmation.status).toBe(201);
	return { cookie, secret: enrolled.secret, backupCodes: (await responseJson<{ backupCodes: string[] }>(confirmation)).backupCodes };
};

let memberEnrollment: Awaited<ReturnType<typeof enrollMember>>;

beforeAll(async () => {
	memberEnrollment = await enrollMember();
});

describe("two-factor REST flows", () => {
	it("enrolls, confirms with the current RFC time step, and exposes ten backup codes once", async () => {
		const cookie = sessionCookie(await ownerLogin());
		const enrollment = await SELF.fetch(jsonRequest("/api/me/two-factor/enrollment", "POST", {}, cookie));
		expect(enrollment.status).toBe(201);
		const enrolled = await responseJson<{ secret: string }>(enrollment);
		const confirmation = await SELF.fetch(
			jsonRequest("/api/me/two-factor/enrollment/confirmation", "POST", { code: await totpCode(enrolled.secret, timeStepAt(new Date())) }, cookie),
		);
		expect(confirmation.status).toBe(201);
		expect((await responseJson<{ backupCodes: string[] }>(confirmation)).backupCodes).toHaveLength(10);
		const disabled = await SELF.fetch(jsonRequest("/api/me/two-factor", "DELETE", { password: ownerPassword }, cookie));
		expect(disabled.status).toBe(204);
	});

	it("returns a login challenge without a cookie and completes it with the next TOTP step", async () => {
		const response = await memberLogin();
		expect(response.status).toBe(200);
		const challenge = await responseJson<{ secondFactorRequired: boolean; challengeToken: string; challengeExpiresAt: string }>(response.clone());
		expect(challenge).toMatchObject({ secondFactorRequired: true, challengeToken: expect.any(String), challengeExpiresAt: expect.any(String) });
		expect(response.headers.has("set-cookie")).toBe(false);
		const completed = await completeLogin(challenge.challengeToken, await totpCode(memberEnrollment.secret, timeStepAt(new Date()) + 1));
		expect(completed.status).toBe(201);
		expect(completed.headers.has("set-cookie")).toBe(true);
	});

	it("accepts each recovery code once and rejects its reuse", async () => {
		const [recoveryCode] = memberEnrollment.backupCodes;
		const first = await completeLogin(await challengeOf(await memberLogin()), recoveryCode);
		expect(first.status).toBe(201);
		const reused = await completeLogin(await challengeOf(await memberLogin()), recoveryCode);
		expect(reused.status).toBe(401);
	});

	it("keeps the secret encrypted at rest, out of the audit log, and out of status responses", async () => {
		const row = await env.DB.prepare("SELECT secret_ciphertext FROM user_two_factors WHERE user_id = ?")
			.bind("member-user")
			.first<{ secret_ciphertext: string }>();
		expect(row?.secret_ciphertext).toMatch(/^v1\./);
		expect(row?.secret_ciphertext).not.toContain(memberEnrollment.secret);
		const ownerCookie = sessionCookie(await ownerLogin());
		const auditLogs = await (await SELF.fetch(jsonRequest(`${tenantPath}/audit-logs`, "GET", undefined, ownerCookie))).text();
		expect(auditLogs).toContain("two_factor.enabled");
		expect(auditLogs).not.toContain(memberEnrollment.secret);
		const status = await (await SELF.fetch(jsonRequest("/api/me/two-factor", "GET", undefined, memberEnrollment.cookie))).text();
		expect(status).not.toContain(memberEnrollment.secret);
	});

	it("does not accept a login challenge token as a session", async () => {
		const challengeToken = await challengeOf(await memberLogin());
		const response = await SELF.fetch(jsonRequest("/api/me", "GET", undefined, `session=${challengeToken}`));
		expect(response.status).toBe(401);
	});

	it("locks after five wrong codes across new challenges and refuses even a recovery code during the lock", async () => {
		const reset = await completeLogin(await challengeOf(await memberLogin()), memberEnrollment.backupCodes[1]);
		expect(reset.status).toBe(201);
		for (let attempt = 0; attempt < 5; attempt++) {
			const failed = await completeLogin(await challengeOf(await memberLogin()), "000000");
			expect(failed.status).toBe(401);
		}
		const locked = await completeLogin(await challengeOf(await memberLogin()), "000000");
		expect(locked.status).toBe(429);
		const recovered = await completeLogin(await challengeOf(await memberLogin()), memberEnrollment.backupCodes[2]);
		expect(recovered.status).toBe(429);
	});

	it("lets only the same-tenant owner reset a member, and refuses a member's reset of the owner", async () => {
		const ownerCookie = sessionCookie(await ownerLogin());
		const reset = await SELF.fetch(jsonRequest(`${tenantPath}/users/member-user/two-factor`, "DELETE", undefined, ownerCookie));
		expect(reset.status).toBe(204);
		const memberCookie = sessionCookie(await memberLogin());
		const forbidden = await SELF.fetch(jsonRequest(`${tenantPath}/users/owner-user/two-factor`, "DELETE", undefined, memberCookie));
		expect(forbidden.status).toBe(403);
	});

	it("gates other APIs behind enrollment when the tenant requires it, and leaves the two-factor endpoints open", async () => {
		const ownerCookie = sessionCookie(await ownerLogin());
		const updated = await SELF.fetch(jsonRequest(`${tenantPath}/two-factor-policy`, "PUT", { required: true }, ownerCookie));
		expect(updated.status).toBe(200);
		const memberCookie = sessionCookie(await memberLogin());
		const gated = await SELF.fetch(jsonRequest(`${tenantPath}/audit-logs`, "GET", undefined, memberCookie));
		expect(gated.status).toBe(403);
		const status = await SELF.fetch(jsonRequest("/api/me/two-factor", "GET", undefined, memberCookie));
		expect(status.status).toBe(200);
		expect(await responseJson<{ setupRequired: boolean }>(status)).toMatchObject({ setupRequired: true });
	});
});
