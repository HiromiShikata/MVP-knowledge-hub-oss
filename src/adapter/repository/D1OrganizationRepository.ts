import type { Organization } from "../../domain/entity/Organization";
import type { OrganizationRepository } from "../../domain/usecase/adapter-interface/OrganizationRepository";

type OrganizationRow = { id: string; tenant_id: string; name: string; parent_organization_id: string | null; created_at: string };

export class D1OrganizationRepository implements OrganizationRepository {
	constructor(private readonly database: D1Database) {}

	async listByTenant(tenantId: string) {
		const { results } = await this.database
			.prepare("SELECT * FROM organizations WHERE tenant_id=? ORDER BY created_at, name")
			.bind(tenantId)
			.all<OrganizationRow>();
		return results.map((row) => ({
			id: row.id,
			tenantId: row.tenant_id,
			name: row.name,
			parentOrganizationId: row.parent_organization_id,
			createdAt: row.created_at,
		}));
	}

	async save(organizations: Organization[]) {
		if (organizations.length === 0) return;
		await this.database.batch(
			organizations.map((organization) =>
				this.database
					.prepare(
						"INSERT INTO organizations (id,tenant_id,name,parent_organization_id,created_at) VALUES (?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name, parent_organization_id=excluded.parent_organization_id",
					)
					.bind(organization.id, organization.tenantId, organization.name, organization.parentOrganizationId, organization.createdAt),
			),
		);
	}

	async delete(id: string) {
		await this.database.batch([
			this.database.prepare("DELETE FROM user_organizations WHERE organization_id=?").bind(id),
			this.database.prepare("DELETE FROM user_viewable_organizations WHERE organization_id=?").bind(id),
			this.database.prepare("DELETE FROM organizations WHERE id=?").bind(id),
		]);
	}
}
