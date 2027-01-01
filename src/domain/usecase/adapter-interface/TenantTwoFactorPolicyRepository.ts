import type { TenantTwoFactorPolicy } from "../../entity/TenantTwoFactorPolicy";
export interface TenantTwoFactorPolicyRepository {
	find(tenantId: string): Promise<TenantTwoFactorPolicy | null>;
	save(policy: TenantTwoFactorPolicy): Promise<void>;
}
