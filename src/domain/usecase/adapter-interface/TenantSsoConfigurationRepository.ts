import type { TenantSsoConfiguration } from "../../entity/TenantSsoConfiguration";

export interface TenantSsoConfigurationRepository {
	find(tenantId: string): Promise<TenantSsoConfiguration | null>;
	findByEmailDomain(emailDomain: string): Promise<TenantSsoConfiguration | null>;
	save(configuration: TenantSsoConfiguration): Promise<void>;
}
