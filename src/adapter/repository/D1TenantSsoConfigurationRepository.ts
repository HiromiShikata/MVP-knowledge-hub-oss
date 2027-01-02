import type { TenantSsoConfiguration } from "../../domain/entity/TenantSsoConfiguration";
import type { TenantSsoConfigurationRepository } from "../../domain/usecase/adapter-interface/TenantSsoConfigurationRepository";

type TenantSsoConfigurationRow = {
	tenant_id: string;
	issuer: string;
	client_id: string;
	client_secret_ciphertext: string;
	email_domain: string;
	sso_only: number;
	updated_at: string;
};

const toConfiguration = (row: TenantSsoConfigurationRow): TenantSsoConfiguration => ({
	tenantId: row.tenant_id,
	issuer: row.issuer,
	clientId: row.client_id,
	clientSecretCiphertext: row.client_secret_ciphertext,
	emailDomain: row.email_domain,
	ssoOnly: row.sso_only === 1,
	updatedAt: row.updated_at,
});

export class D1TenantSsoConfigurationRepository implements TenantSsoConfigurationRepository {
	constructor(private readonly database: D1Database) {}

	async find(tenantId: string) {
		const row = await this.database.prepare("SELECT * FROM tenant_sso_configurations WHERE tenant_id=?").bind(tenantId).first<TenantSsoConfigurationRow>();
		return row ? toConfiguration(row) : null;
	}

	async findByEmailDomain(emailDomain: string) {
		const row = await this.database
			.prepare("SELECT * FROM tenant_sso_configurations WHERE email_domain=?")
			.bind(emailDomain)
			.first<TenantSsoConfigurationRow>();
		return row ? toConfiguration(row) : null;
	}

	async save(configuration: TenantSsoConfiguration) {
		await this.database
			.prepare(
				"INSERT INTO tenant_sso_configurations (tenant_id,issuer,client_id,client_secret_ciphertext,email_domain,sso_only,updated_at) VALUES (?,?,?,?,?,?,?) ON CONFLICT(tenant_id) DO UPDATE SET issuer=excluded.issuer,client_id=excluded.client_id,client_secret_ciphertext=excluded.client_secret_ciphertext,email_domain=excluded.email_domain,sso_only=excluded.sso_only,updated_at=excluded.updated_at",
			)
			.bind(
				configuration.tenantId,
				configuration.issuer,
				configuration.clientId,
				configuration.clientSecretCiphertext,
				configuration.emailDomain,
				configuration.ssoOnly ? 1 : 0,
				configuration.updatedAt,
			)
			.run();
	}
}
