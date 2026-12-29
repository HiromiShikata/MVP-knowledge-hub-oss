import type { Role } from "../../entity/Role";
import type { Tenant } from "../../entity/Tenant";
import type { OwnerStatus } from "../output";

export type TenantWithMembership = Tenant & { ownerStatus: OwnerStatus; userCount: number };

export interface TenantRepository {
	findByIdOrSlug(idOrSlug: string): Promise<Tenant | null>;
	listWithMembership(): Promise<TenantWithMembership[]>;
	insert(tenant: Tenant, ownerRole: Role): Promise<void>;
	update(tenant: Tenant): Promise<void>;
}
