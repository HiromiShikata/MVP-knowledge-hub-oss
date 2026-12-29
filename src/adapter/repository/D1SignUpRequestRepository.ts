import type { SignUpRequest } from "../../domain/entity/SignUpRequest";
import type { SignUpCompletion, SignUpRequestRepository } from "../../domain/usecase/adapter-interface/SignUpRepositories";

type SignUpRequestRow = {
	id: string;
	company_name: string;
	name: string;
	email: string;
	password_hash: string | null;
	token_hash: string;
	terms_version: string;
	consented_at: string;
	expires_at: string;
	used_at: string | null;
	tenant_id: string | null;
	created_at: string;
};

const toRequest = (row: SignUpRequestRow): SignUpRequest => ({
	id: row.id,
	companyName: row.company_name,
	name: row.name,
	email: row.email,
	passwordHash: row.password_hash,
	tokenHash: row.token_hash,
	termsVersion: row.terms_version,
	consentedAt: row.consented_at,
	expiresAt: row.expires_at,
	usedAt: row.used_at,
	tenantId: row.tenant_id,
	createdAt: row.created_at,
});

export class D1SignUpRequestRepository implements SignUpRequestRepository {
	constructor(private readonly database: D1Database) {}

	async findByTokenHash(tokenHash: string) {
		const row = await this.database.prepare("SELECT * FROM sign_up_requests WHERE token_hash=?").bind(tokenHash).first<SignUpRequestRow>();
		return row ? toRequest(row) : null;
	}

	async insert(request: SignUpRequest) {
		await this.database
			.prepare(
				"INSERT INTO sign_up_requests (id,company_name,name,email,password_hash,token_hash,terms_version,consented_at,expires_at,used_at,tenant_id,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
			)
			.bind(
				request.id,
				request.companyName,
				request.name,
				request.email,
				request.passwordHash,
				request.tokenHash,
				request.termsVersion,
				request.consentedAt,
				request.expiresAt,
				request.usedAt,
				request.tenantId,
				request.createdAt,
			)
			.run();
	}

	async delete(id: string) {
		await this.database.prepare("DELETE FROM sign_up_requests WHERE id=? AND used_at IS NULL").bind(id).run();
	}

	// The first statement claims the request. Every later statement runs only when that claim marked this tenant on the request,
	// so a failed or already-used claim writes nothing. A failing statement rolls back the whole batch.
	async complete(completion: SignUpCompletion) {
		const { requestId, usedAt, tenant, ownerRole, owner, auditLog } = completion;
		const guard = "EXISTS (SELECT 1 FROM sign_up_requests WHERE id=? AND used_at=? AND tenant_id=?)";
		const guardBinds = [requestId, usedAt, tenant.id];
		const result = await this.database.batch([
			this.database
				.prepare("UPDATE sign_up_requests SET used_at=?,password_hash=NULL,tenant_id=? WHERE id=? AND used_at IS NULL AND password_hash IS NOT NULL")
				.bind(usedAt, tenant.id, requestId),
			this.database
				.prepare(`INSERT INTO tenants (id,slug,name,website_url,status,notification_email,created_at) SELECT ?,?,?,?,?,?,? WHERE ${guard}`)
				.bind(tenant.id, tenant.slug, tenant.name, tenant.websiteUrl, tenant.status, tenant.notificationEmail, tenant.createdAt, ...guardBinds),
			this.database
				.prepare(`INSERT INTO roles (id,tenant_id,name,is_owner,created_at) SELECT ?,?,?,1,? WHERE ${guard}`)
				.bind(ownerRole.id, ownerRole.tenantId, ownerRole.name, ownerRole.createdAt, ...guardBinds),
			this.database
				.prepare(
					`INSERT INTO users (id,tenant_id,name,email,password_hash,is_super_admin,status,consented_at,created_at) SELECT ?,?,?,?,?,0,'active',?,? WHERE ${guard}`,
				)
				.bind(owner.id, owner.tenantId, owner.name, owner.email, owner.passwordHash, owner.consentedAt, owner.createdAt, ...guardBinds),
			this.database.prepare(`INSERT INTO user_roles (user_id,role_id) SELECT ?,? WHERE ${guard}`).bind(owner.id, ownerRole.id, ...guardBinds),
			this.database
				.prepare(
					`INSERT INTO audit_logs (id,tenant_id,actor_user_id,action,target_type,target_id,target_label,created_at) SELECT ?,?,?,?,?,?,?,? WHERE ${guard}`,
				)
				.bind(
					auditLog.id,
					auditLog.tenantId,
					auditLog.actorUserId,
					auditLog.action,
					auditLog.targetType,
					auditLog.targetId,
					auditLog.targetLabel,
					auditLog.createdAt,
					...guardBinds,
				),
		]);
		return result[0]?.meta.changes === 1;
	}
}
