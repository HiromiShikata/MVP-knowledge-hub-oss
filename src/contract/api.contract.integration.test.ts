import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { jsonRequest, login, responseJson } from "../adapter/endpoint/rest/api.testSupport";
import { validateApiResponse } from "./api";

const uniqueEmail = () => `contract-${crypto.randomUUID()}@example.com`;

describe("REST API response contracts", () => {
	it("validates every successful REST response with a body", async () => {
		const validate = async (endpointName: string, response: Response, expectedStatus: number, bodyExpected = true) => {
			expect(response.status).toBe(expectedStatus);
			if (!bodyExpected) return;
			const body = await responseJson<unknown>(response);
			const result = validateApiResponse(endpointName, body);
			expect(result).toEqual({ ok: true, errors: [] });
			return body;
		};
		await validate("GET /api/health", await SELF.fetch(jsonRequest("/api/health")), 200);
		const owner = await login("owner@example.com", "ExampleOnlyPassword!2026");
		const ownerCookie = owner.cookie as string;
		await validate("POST /api/sessions", owner.response, 201);
		const superAdmin = await login("super-admin@example.com", "ExampleOnlyPassword!2026");
		const superCookie = superAdmin.cookie as string;
		expect(superAdmin.response.status).toBe(201);
		const invited = await SELF.fetch(
			jsonRequest("/api/tenants/tenant-example/users", "POST", { name: "契約招待", email: uniqueEmail(), roleIds: [] }, ownerCookie),
		);
		const invitation = (await validate("POST /api/tenants/{tenantId}/users", invited, 201)) as { invitationPath: string };
		await validate("GET /api/invitations/{token}", await SELF.fetch(jsonRequest(`/api${invitation.invitationPath}`)), 200);
		const accepted = await SELF.fetch(
			jsonRequest(`/api${invitation.invitationPath}/acceptance`, "POST", { name: "契約利用者", password: "ContractPassword!2026", consent: true }),
		);
		await validate("POST /api/invitations/{token}/acceptance", accepted, 201);

		await validate("GET /api/me", await SELF.fetch(jsonRequest("/api/me", "GET", undefined, ownerCookie)), 200);
		await validate("GET /api/users", await SELF.fetch(jsonRequest("/api/users", "GET", undefined, superCookie)), 200);
		await validate("GET /api/tenants", await SELF.fetch(jsonRequest("/api/tenants", "GET", undefined, superCookie)), 200);
		const createdTenant = await SELF.fetch(
			jsonRequest("/api/tenants", "POST", { slug: `contract-${crypto.randomUUID()}`, name: "契約テナント", websiteUrl: null }, superCookie),
		);
		const tenant = (await validate("POST /api/tenants", createdTenant, 201)) as { id: string };
		const prefix = `/api/tenants/${tenant.id}`;
		const check = (method: string, path: string, body?: unknown) => SELF.fetch(jsonRequest(path, method, body, superCookie));

		await validate("GET /api/tenants/{tenantId}", await check("GET", prefix), 200);
		await validate("PUT /api/tenants/{tenantId}/status", await check("PUT", `${prefix}/status`, { status: "active" }), 200);
		const ownerInvitation = await check("POST", `${prefix}/owner-invitations`, { name: "契約オーナー", email: uniqueEmail() });
		await validate("POST /api/tenants/{tenantId}/owner-invitations", ownerInvitation, 201);
		await validate("GET /api/tenants/{tenantId}/settings", await check("GET", `${prefix}/settings`), 200);
		await validate(
			"PUT /api/tenants/{tenantId}/settings",
			await check("PUT", `${prefix}/settings`, { name: "契約テナント更新", notificationEmail: null }),
			200,
		);
		await validate("GET /api/tenants/{tenantId}/audit-logs", await check("GET", `${prefix}/audit-logs`), 200);
		await validate("GET /api/tenants/{tenantId}/summary", await check("GET", `${prefix}/summary`), 200);
		await validate("GET /api/tenants/{tenantId}/users", await check("GET", `${prefix}/users`), 200);
		const createdUser = await check("POST", `${prefix}/users`, { name: "契約ユーザー", email: uniqueEmail(), roleIds: [] });
		const createdUserBody = (await validate("POST /api/tenants/{tenantId}/users", createdUser, 201)) as { user: { id: string } };
		const userId = createdUserBody.user.id;
		await validate(
			"POST /api/tenants/{tenantId}/user-imports",
			await check("POST", `${prefix}/user-imports`, { csv: "氏名,メールアドレス,所属組織,閲覧可能組織,ロール\n" }),
			200,
		);
		await validate("POST /api/tenants/{tenantId}/users/{userId}/invitations", await check("POST", `${prefix}/users/${userId}/invitations`), 201);
		await validate("PUT /api/tenants/{tenantId}/users/{userId}/status", await check("PUT", `${prefix}/users/${userId}/status`, { status: "active" }), 200);
		await validate("PUT /api/tenants/{tenantId}/users/{userId}/roles", await check("PUT", `${prefix}/users/${userId}/roles`, { roleIds: [] }), 200);
		await validate(
			"PUT /api/tenants/{tenantId}/users/{userId}/organizations",
			await check("PUT", `${prefix}/users/${userId}/organizations`, { organizationIds: [], viewableOrganizationIds: [] }),
			200,
		);
		await validate("GET /api/tenants/{tenantId}/roles", await check("GET", `${prefix}/roles`), 200);
		const createdRole = await check("POST", `${prefix}/roles`, { name: `契約ロール-${crypto.randomUUID()}`, permissions: [] });
		const role = (await validate("POST /api/tenants/{tenantId}/roles", createdRole, 201)) as { id: string };
		await validate("GET /api/tenants/{tenantId}/roles/{roleId}", await check("GET", `${prefix}/roles/${role.id}`), 200);
		await validate(
			"PUT /api/tenants/{tenantId}/roles/{roleId}",
			await check("PUT", `${prefix}/roles/${role.id}`, { name: "契約ロール更新", permissions: [] }),
			200,
		);
		await validate("GET /api/tenants/{tenantId}/organizations", await check("GET", `${prefix}/organizations`), 200);
		const createdOrganization = await check("POST", `${prefix}/organizations`, { name: `契約組織-${crypto.randomUUID()}`, parentOrganizationId: null });
		const organization = (await validate("POST /api/tenants/{tenantId}/organizations", createdOrganization, 201)) as { id: string };
		await validate(
			"PUT /api/tenants/{tenantId}/organizations/{organizationId}",
			await check("PUT", `${prefix}/organizations/${organization.id}`, { name: "契約組織更新", parentOrganizationId: null }),
			200,
		);
		await validate(
			"POST /api/tenants/{tenantId}/organization-imports",
			await check("POST", `${prefix}/organization-imports`, { csv: "組織名,上位組織名\n" }),
			200,
		);
		await validate(
			"DELETE /api/tenants/{tenantId}/organizations/{organizationId}",
			await check("DELETE", `${prefix}/organizations/${organization.id}`),
			204,
			false,
		);
	});

	it("validates representative 400, 401, and 404 error responses", async () => {
		const validate = async (endpointName: string, response: Response, expectedStatus: number) => {
			expect(response.status).toBe(expectedStatus);
			const result = validateApiResponse(endpointName, await responseJson<unknown>(response));
			expect(result).toEqual({ ok: true, errors: [] });
		};
		const owner = await login("owner@example.com", "ExampleOnlyPassword!2026");
		await validate(
			"POST /api/tenants/{tenantId}/users",
			await SELF.fetch(jsonRequest("/api/tenants/tenant-example/users", "POST", { email: "not-an-email", roleIds: [] }, owner.cookie as string)),
			400,
		);
		await validate("GET /api/me", await SELF.fetch(jsonRequest("/api/me")), 401);
		await validate("GET /api/invitations/{token}", await SELF.fetch(jsonRequest("/api/invitations/missing-token")), 404);
	});

	it("validates the knowledge REST responses", async () => {
		const validate = async (endpointName: string, response: Response, expectedStatus: number) => {
			expect(response.status).toBe(expectedStatus);
			const result = validateApiResponse(endpointName, await responseJson<unknown>(response));
			expect(result).toEqual({ ok: true, errors: [] });
		};
		const owner = await login("owner@example.com", "ExampleOnlyPassword!2026");
		const cookie = owner.cookie as string;
		const prefix = "/api/tenants/tenant-example";
		await validate(
			"GET /api/tenants/{tenantId}/knowledge-sources",
			await SELF.fetch(jsonRequest(`${prefix}/knowledge-sources`, "GET", undefined, cookie)),
			200,
		);
		await validate(
			"GET /api/tenants/{tenantId}/knowledge-questions",
			await SELF.fetch(jsonRequest(`${prefix}/knowledge-questions`, "GET", undefined, cookie)),
			200,
		);
		const unknown = `zqxv${crypto.randomUUID().replaceAll("-", "")}`;
		await validate(
			"POST /api/tenants/{tenantId}/knowledge-questions",
			await SELF.fetch(jsonRequest(`${prefix}/knowledge-questions`, "POST", { question: unknown }, cookie)),
			201,
		);
	});
});
