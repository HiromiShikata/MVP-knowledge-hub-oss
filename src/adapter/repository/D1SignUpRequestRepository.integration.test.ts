import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import type { SignUpRequest } from "../../domain/entity/SignUpRequest";
import { D1SignUpRequestRepository } from "./D1SignUpRequestRepository";

const createdAt = "2026-12-29T00:00:00.000Z";
const expiresAt = "2026-12-30T00:00:00.000Z";

const newRequest = (email: string): SignUpRequest => ({
	id: `sign-up-${crypto.randomUUID()}`,
	companyName: "サンプル株式会社",
	name: "全体管理者",
	email,
	passwordHash: "pbkdf2$00$11",
	tokenHash: `token-${crypto.randomUUID()}`,
	termsVersion: "2026-12-29",
	consentedAt: createdAt,
	expiresAt,
	usedAt: null,
	tenantId: null,
	createdAt,
});

const completionFor = (request: SignUpRequest, ownerEmail: string) => {
	const tenantId = `tenant-${crypto.randomUUID()}`;
	const ownerId = `owner-${crypto.randomUUID()}`;
	return {
		requestId: request.id,
		usedAt: "2026-12-29T01:00:00.000Z",
		tenant: { id: tenantId, slug: tenantId, name: "サンプル株式会社", websiteUrl: null, status: "active" as const, notificationEmail: null, createdAt },
		ownerRole: { id: `role-${tenantId}`, tenantId, name: "Owner", isOwner: true, createdAt },
		owner: {
			id: ownerId,
			tenantId,
			name: "全体管理者",
			email: ownerEmail,
			passwordHash: "pbkdf2$00$11",
			isSuperAdmin: false,
			status: "active" as const,
			consentedAt: createdAt,
			createdAt,
		},
		auditLog: {
			id: `audit-${crypto.randomUUID()}`,
			tenantId,
			actorUserId: ownerId,
			action: "tenant.created" as const,
			targetType: "tenant",
			targetId: tenantId,
			targetLabel: "サンプル株式会社",
			createdAt,
		},
		tenantId,
	};
};

describe("D1 sign-up request repository completion", () => {
	it("creates nothing and leaves the request usable when the Owner email is already registered", async () => {
		const existingEmail = `existing-${crypto.randomUUID()}@example.com`;
		await env.DB.prepare(
			"INSERT INTO users (id,tenant_id,name,email,password_hash,is_super_admin,status,consented_at,created_at) VALUES (?,NULL,?,?,NULL,0,'active',NULL,?)",
		)
			.bind(`existing-user-${crypto.randomUUID()}`, "既存", existingEmail, createdAt)
			.run();
		const repository = new D1SignUpRequestRepository(env.DB);
		const request = newRequest(existingEmail);
		await repository.insert(request);
		const completion = completionFor(request, existingEmail);

		await expect(repository.complete(completion)).rejects.toThrow();

		const stored = await env.DB.prepare("SELECT used_at,tenant_id FROM sign_up_requests WHERE id=?")
			.bind(request.id)
			.first<{ used_at: string | null; tenant_id: string | null }>();
		expect(stored).toEqual({ used_at: null, tenant_id: null });
		const tenants = await env.DB.prepare("SELECT count(*) AS total FROM tenants WHERE id=?").bind(completion.tenant.id).first<{ total: number }>();
		const roles = await env.DB.prepare("SELECT count(*) AS total FROM roles WHERE tenant_id=?").bind(completion.tenant.id).first<{ total: number }>();
		const audits = await env.DB.prepare("SELECT count(*) AS total FROM audit_logs WHERE tenant_id=?").bind(completion.tenant.id).first<{ total: number }>();
		expect([tenants?.total, roles?.total, audits?.total]).toEqual([0, 0, 0]);
	});

	it("completes once, clears the stored password hash, keeps the terms version, and refuses a second completion", async () => {
		const email = `applicant-${crypto.randomUUID()}@example.com`;
		const repository = new D1SignUpRequestRepository(env.DB);
		const request = newRequest(email);
		await repository.insert(request);
		const completion = completionFor(request, email);

		expect(await repository.complete(completion)).toBe(true);
		expect(await repository.complete(completionFor(request, `other-${email}`))).toBe(false);

		const stored = await env.DB.prepare("SELECT used_at,password_hash,tenant_id,terms_version,consented_at FROM sign_up_requests WHERE id=?")
			.bind(request.id)
			.first<Record<string, string | null>>();
		expect(stored).toEqual({
			used_at: completion.usedAt,
			password_hash: null,
			tenant_id: completion.tenant.id,
			terms_version: "2026-12-29",
			consented_at: createdAt,
		});
		const owners = await env.DB.prepare("SELECT u.status FROM users u JOIN user_roles ur ON ur.user_id=u.id WHERE u.tenant_id=?")
			.bind(completion.tenant.id)
			.all<{ status: string }>();
		expect(owners.results).toEqual([{ status: "active" }]);
	});

	it("deletes only unconfirmed requests whose expiry has been reached", async () => {
		const repository = new D1SignUpRequestRepository(env.DB);
		const expired = newRequest(`expired-${crypto.randomUUID()}@example.com`);
		const usable = newRequest(`usable-${crypto.randomUUID()}@example.com`);
		const used = newRequest(`used-${crypto.randomUUID()}@example.com`);
		await repository.insert(expired);
		await repository.insert(usable);
		await repository.insert(used);
		await env.DB.prepare("UPDATE sign_up_requests SET expires_at=? WHERE id=?").bind("2027-01-01T11:59:59.999Z", expired.id).run();
		await env.DB.prepare("UPDATE sign_up_requests SET expires_at=? WHERE id=?").bind("2027-01-01T12:00:00.001Z", usable.id).run();
		await env.DB.prepare("UPDATE sign_up_requests SET expires_at=?,used_at=? WHERE id=?")
			.bind("2027-01-01T11:59:59.999Z", "2027-01-01T11:30:00.000Z", used.id)
			.run();

		await repository.deleteExpiredUnconfirmed("2027-01-01T12:00:00.000Z");

		const stored = await env.DB.prepare("SELECT id FROM sign_up_requests WHERE id IN (?,?,?) ORDER BY id")
			.bind(expired.id, usable.id, used.id)
			.all<{ id: string }>();
		expect(stored.results).toEqual([used.id, usable.id].sort().map((id) => ({ id })));
	});
});
