import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import type { User } from "../../domain/entity/User";
import { D1AccountInvitationRepository } from "./D1AccountInvitationRepository";

const createdAt = "2026-12-28T00:00:00.000Z";

const seedInvitedUser = async () => {
	const userId = `invitation-user-${crypto.randomUUID()}`;
	const invitationId = `invitation-${crypto.randomUUID()}`;
	await env.DB.batch([
		env.DB.prepare("INSERT INTO users (id,tenant_id,name,email,password_hash,is_super_admin,status,consented_at,created_at) VALUES (?,?,?,?,?,?,?,?,?)").bind(
			userId,
			"tenant-example",
			"招待前",
			`${userId}@example.com`,
			null,
			0,
			"invited",
			null,
			createdAt,
		),
		env.DB.prepare(
			"INSERT INTO account_invitations (id,tenant_id,user_id,token_hash,issued_by_user_id,expires_at,used_at,created_at) VALUES (?,?,?,?,?,?,?,?)",
		).bind(invitationId, "tenant-example", userId, `token-${invitationId}`, "owner-user", "2027-01-28T00:00:00.000Z", null, createdAt),
	]);
	return { userId, invitationId };
};

const acceptingUser = (userId: string, passwordHash: string, consentedAt: string): User => ({
	id: userId,
	tenantId: "tenant-example",
	name: "招待を受けた人",
	email: `${userId}@example.com`,
	passwordHash,
	isSuperAdmin: false,
	status: "active",
	consentedAt,
	createdAt,
});

const storedPasswordHashOf = async (userId: string) =>
	(await env.DB.prepare("SELECT password_hash FROM users WHERE id=?").bind(userId).first<{ password_hash: string | null }>())?.password_hash;

describe("D1 account invitation repository", () => {
	it("accepts an invitation once when the same usedAt is accepted twice, keeping the first passwordHash", async () => {
		const { userId, invitationId } = await seedInvitedUser();
		const repository = new D1AccountInvitationRepository(env.DB);
		const usedAt = "2026-12-28T01:00:00.000Z";

		expect(await repository.accept(invitationId, usedAt, acceptingUser(userId, "password-hash-a", usedAt))).toBe(true);
		expect(await storedPasswordHashOf(userId)).toBe("password-hash-a");

		expect(await repository.accept(invitationId, usedAt, acceptingUser(userId, "password-hash-b", usedAt))).toBe(false);
		expect(await storedPasswordHashOf(userId)).toBe("password-hash-a");
	});

	it("rejects a later accept with a different usedAt after the invitation is used and keeps the first passwordHash", async () => {
		const { userId, invitationId } = await seedInvitedUser();
		const repository = new D1AccountInvitationRepository(env.DB);
		const firstUsedAt = "2026-12-28T01:00:00.000Z";
		const laterUsedAt = "2026-12-28T03:00:00.000Z";

		expect(await repository.accept(invitationId, firstUsedAt, acceptingUser(userId, "password-hash-a", firstUsedAt))).toBe(true);
		expect(await repository.accept(invitationId, laterUsedAt, acceptingUser(userId, "password-hash-c", laterUsedAt))).toBe(false);
		expect(await storedPasswordHashOf(userId)).toBe("password-hash-a");
	});

	it("does not update a user when accepting an already used invitation", async () => {
		const userId = `invitation-user-${crypto.randomUUID()}`;
		const invitationId = `invitation-${crypto.randomUUID()}`;
		const createdAt = "2026-12-28T00:00:00.000Z";
		await env.DB.batch([
			env.DB.prepare("INSERT INTO users (id,tenant_id,name,email,password_hash,is_super_admin,status,consented_at,created_at) VALUES (?,?,?,?,?,?,?,?,?)").bind(
				userId,
				"tenant-example",
				"招待前",
				`${userId}@example.com`,
				null,
				0,
				"invited",
				null,
				createdAt,
			),
			env.DB.prepare(
				"INSERT INTO account_invitations (id,tenant_id,user_id,token_hash,issued_by_user_id,expires_at,used_at,created_at) VALUES (?,?,?,?,?,?,?,?)",
			).bind(invitationId, "tenant-example", userId, `token-${invitationId}`, "owner-user", "2027-01-28T00:00:00.000Z", null, createdAt),
		]);
		const repository = new D1AccountInvitationRepository(env.DB);
		const firstUser: User = {
			id: userId,
			tenantId: "tenant-example",
			name: "最初の名前",
			email: `${userId}@example.com`,
			passwordHash: "password-hash-a",
			isSuperAdmin: false,
			status: "active",
			consentedAt: "2026-12-28T01:00:00.000Z",
			createdAt,
		};
		expect(await repository.accept(invitationId, "2026-12-28T01:00:00.000Z", firstUser)).toBe(true);
		const afterFirstAccept = await env.DB.prepare("SELECT * FROM users WHERE id=?").bind(userId).first<Record<string, unknown>>();

		const secondUser = { ...firstUser, name: "二度目の名前", passwordHash: "password-hash-b", consentedAt: "2026-12-28T02:00:00.000Z" };
		expect(await repository.accept(invitationId, "2026-12-28T02:00:00.000Z", secondUser)).toBe(false);
		const afterSecondAccept = await env.DB.prepare("SELECT * FROM users WHERE id=?").bind(userId).first<Record<string, unknown>>();

		expect(afterSecondAccept).toEqual(afterFirstAccept);
	});
});
