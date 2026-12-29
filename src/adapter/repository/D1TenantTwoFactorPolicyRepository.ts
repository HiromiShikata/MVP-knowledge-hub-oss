import type { TenantTwoFactorPolicyRepository } from "../../domain/usecase/adapter-interface/TenantTwoFactorPolicyRepository";
export class D1TenantTwoFactorPolicyRepository implements TenantTwoFactorPolicyRepository {
	constructor(private readonly database: D1Database) {}
	async find(tenantId: string) {
		const r = await this.database
			.prepare("SELECT * FROM tenant_two_factor_policies WHERE tenant_id=?")
			.bind(tenantId)
			.first<{ tenant_id: string; required: number }>();
		return r ? { tenantId: r.tenant_id, required: Boolean(r.required) } : null;
	}
	async save(v: { tenantId: string; required: boolean }) {
		await this.database
			.prepare("INSERT INTO tenant_two_factor_policies (tenant_id,required) VALUES (?,?) ON CONFLICT(tenant_id) DO UPDATE SET required=excluded.required")
			.bind(v.tenantId, v.required ? 1 : 0)
			.run();
	}
}
