import type { Role } from "../../domain/entity/Role";
import type { Tenant, TenantStatus } from "../../domain/entity/Tenant";
import type { TenantRepository, TenantWithMembership } from "../../domain/usecase/adapter-interface/TenantRepository";

type TenantRow = {
	id: string;
	slug: string;
	name: string;
	website_url: string | null;
	status: TenantStatus;
	notification_email: string | null;
	created_at: string;
};
type MembershipRow = TenantRow & { active_owners: number; invited_owners: number; user_count: number };

const toTenant = (row: TenantRow): Tenant => ({
	id: row.id,
	slug: row.slug,
	name: row.name,
	websiteUrl: row.website_url,
	status: row.status,
	notificationEmail: row.notification_email,
	createdAt: row.created_at,
});

const ownerCount = (status: "active" | "invited") =>
	`(SELECT count(*) FROM users u JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id WHERE u.tenant_id=t.id AND r.is_owner=1 AND u.status='${status}')`;

export class D1TenantRepository implements TenantRepository {
	constructor(private readonly database: D1Database) {}

	async findByIdOrSlug(idOrSlug: string) {
		const row = await this.database.prepare("SELECT * FROM tenants WHERE id=?1 OR slug=?1").bind(idOrSlug).first<TenantRow>();
		return row ? toTenant(row) : null;
	}

	async listWithMembership(): Promise<TenantWithMembership[]> {
		const { results } = await this.database
			.prepare(
				`SELECT t.*, ${ownerCount("active")} active_owners, ${ownerCount("invited")} invited_owners, (SELECT count(*) FROM users u WHERE u.tenant_id=t.id) user_count FROM tenants t ORDER BY t.created_at, t.name`,
			)
			.all<MembershipRow>();
		return results.map((row) => ({
			...toTenant(row),
			ownerStatus: row.active_owners > 0 ? "active" : row.invited_owners > 0 ? "invited" : "none",
			userCount: row.user_count,
		}));
	}

	async insert(tenant: Tenant, ownerRole: Role) {
		await this.database.batch([
			this.database
				.prepare("INSERT INTO tenants (id,slug,name,website_url,status,notification_email,created_at) VALUES (?,?,?,?,?,?,?)")
				.bind(tenant.id, tenant.slug, tenant.name, tenant.websiteUrl, tenant.status, tenant.notificationEmail, tenant.createdAt),
			this.database
				.prepare("INSERT INTO roles (id,tenant_id,name,is_owner,created_at) VALUES (?,?,?,1,?)")
				.bind(ownerRole.id, ownerRole.tenantId, ownerRole.name, ownerRole.createdAt),
		]);
	}

	async update(tenant: Tenant) {
		await this.database
			.prepare("UPDATE tenants SET name=?,website_url=?,status=?,notification_email=? WHERE id=?")
			.bind(tenant.name, tenant.websiteUrl, tenant.status, tenant.notificationEmail, tenant.id)
			.run();
	}
}
