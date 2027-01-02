import type { Tenant } from "../entity/Tenant";
import type { TenantSsoConfiguration } from "../entity/TenantSsoConfiguration";
import { isValidEmailDomain, isValidIssuerUrl } from "../policy/ssoPolicy";
import { recordAuditLog } from "./accessControl";
import type { Clock } from "./adapter-interface/Clock";
import type { Repositories } from "./adapter-interface/Repositories";
import type { SecretCipher } from "./adapter-interface/SecretCipher";
import type { CurrentUser } from "./CurrentUser";
import { DomainError } from "./DomainError";
import { type Input, requireText } from "./input";
import type { SsoConfigurationResponse } from "./output";

const toResponse = (configuration: TenantSsoConfiguration): SsoConfigurationResponse => ({
	issuer: configuration.issuer,
	clientId: configuration.clientId,
	emailDomain: configuration.emailDomain,
	ssoOnly: configuration.ssoOnly,
	clientSecretConfigured: configuration.clientSecretCiphertext !== "",
});

const requireTenantOwner = (current: CurrentUser, tenant: Tenant) => {
	if (current.actor.tenantId !== tenant.id || !current.actor.roles.some((role) => role.isOwner)) throw new DomainError("forbidden");
};

export class SsoConfigurationUseCase {
	constructor(
		private readonly repositories: Repositories,
		private readonly clock: Clock,
		private readonly secretCipher: SecretCipher,
	) {}

	async getConfiguration(current: CurrentUser, tenant: Tenant): Promise<SsoConfigurationResponse> {
		requireTenantOwner(current, tenant);
		const configuration = await this.store().configurations.find(tenant.id);
		if (!configuration) throw new DomainError("sso_not_configured");
		return toResponse(configuration);
	}

	async saveConfiguration(current: CurrentUser, tenant: Tenant, input: Input): Promise<SsoConfigurationResponse> {
		requireTenantOwner(current, tenant);
		const configurations = this.store().configurations;
		const issuer = requireText(input.issuer);
		if (!isValidIssuerUrl(issuer)) throw new DomainError("invalid_input");
		const clientId = requireText(input.clientId);
		const emailDomain = requireText(input.emailDomain).toLowerCase();
		if (!isValidEmailDomain(emailDomain)) throw new DomainError("invalid_input");
		if (typeof input.ssoOnly !== "boolean") throw new DomainError("invalid_input");
		const existing = await configurations.find(tenant.id);
		const clientSecretCiphertext =
			input.clientSecret === undefined ? (existing?.clientSecretCiphertext ?? null) : await this.secretCipher.encrypt(requireText(input.clientSecret));
		if (clientSecretCiphertext === null) throw new DomainError("invalid_input");
		const claimedBy = await configurations.findByEmailDomain(emailDomain);
		if (claimedBy && claimedBy.tenantId !== tenant.id) throw new DomainError("sso_domain_taken");
		const saved: TenantSsoConfiguration = {
			tenantId: tenant.id,
			issuer,
			clientId,
			clientSecretCiphertext,
			emailDomain,
			ssoOnly: input.ssoOnly,
			updatedAt: this.clock.now().toISOString(),
		};
		await configurations.save(saved);
		await recordAuditLog(
			this.repositories.auditLogs,
			{ tenantId: tenant.id, actorUserId: current.user.id, action: "sso.configured", targetType: "sso", targetId: tenant.id, targetLabel: emailDomain },
			this.clock,
		);
		return toResponse(saved);
	}

	private store() {
		const configurations = this.repositories.tenantSsoConfigurations;
		if (!configurations) throw new Error("SSO repositories are not configured");
		return { configurations };
	}
}
