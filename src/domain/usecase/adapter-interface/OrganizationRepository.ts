import type { Organization } from "../../entity/Organization";

export interface OrganizationRepository {
	listByTenant(tenantId: string): Promise<Organization[]>;
	save(organizations: Organization[]): Promise<void>;
	delete(id: string): Promise<void>;
}
