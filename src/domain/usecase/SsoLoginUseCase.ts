import type { SsoTransaction } from "../entity/SsoTransaction";
import type { TenantSsoConfiguration } from "../entity/TenantSsoConfiguration";
import { createSecretToken, hashSecretToken } from "../password/secretToken";
import { codeChallengeOf, emailDomainOf, requireVerifiedEmail } from "../policy/ssoPolicy";
import { recordAuditLog } from "./accessControl";
import type { Clock } from "./adapter-interface/Clock";
import type { OpenIdProvider, OpenIdProviderMetadata } from "./adapter-interface/OpenIdProvider";
import type { Repositories } from "./adapter-interface/Repositories";
import type { SecretCipher } from "./adapter-interface/SecretCipher";
import { DomainError } from "./DomainError";
import { type Input, requireEmail } from "./input";
import type { LoginStart } from "./SessionUseCase";
import { SessionUseCase } from "./SessionUseCase";

export const ssoTransactionLifetimeSeconds = 600;

export type SsoCallback = { state: string | null; code: string | null; browserToken: string | null };

const ssoRedirectUri = (appOrigin: string | null) => {
	if (appOrigin === null || appOrigin === "") throw new DomainError("public_app_url_not_configured", [], { setting: "PUBLIC_APP_URL" });
	return `${appOrigin}/api/sso/callback`;
};

export class SsoLoginUseCase {
	constructor(
		private readonly repositories: Repositories,
		private readonly clock: Clock,
		private readonly secretCipher: SecretCipher,
		private readonly provider: OpenIdProvider,
	) {}

	async startAuthorization(input: Input, appOrigin: string | null) {
		const { configurations, transactions } = this.store();
		const email = requireEmail(input.email);
		const configuration = await configurations.findByEmailDomain(emailDomainOf(email));
		if (!configuration) throw new DomainError("sso_not_configured");
		const redirectUri = ssoRedirectUri(appOrigin);
		const metadata = await this.provider.discover(configuration.issuer);
		const state = createSecretToken();
		const browserToken = createSecretToken();
		const nonce = createSecretToken();
		const codeVerifier = createSecretToken();
		const now = this.clock.now();
		const expiresAt = new Date(now.getTime() + ssoTransactionLifetimeSeconds * 1000).toISOString();
		await transactions.insert({
			id: crypto.randomUUID(),
			tenantId: configuration.tenantId,
			stateHash: await hashSecretToken(state),
			browserHash: await hashSecretToken(browserToken),
			nonceHash: await hashSecretToken(nonce),
			codeVerifierCiphertext: await this.secretCipher.encrypt(codeVerifier),
			expiresAt,
			usedAt: null,
			consentedAt: input.consent === true ? now.toISOString() : null,
			createdAt: now.toISOString(),
		});
		const authorizationUrl = new URL(metadata.authorizationEndpoint);
		const parameters: Record<string, string> = {
			response_type: "code",
			client_id: configuration.clientId,
			redirect_uri: redirectUri,
			scope: "openid email",
			state,
			nonce,
			code_challenge: await codeChallengeOf(codeVerifier),
			code_challenge_method: "S256",
		};
		for (const [name, value] of Object.entries(parameters)) authorizationUrl.searchParams.set(name, value);
		return { authorizationUrl: authorizationUrl.toString(), expiresAt, browserToken };
	}

	async completeAuthorization(callback: SsoCallback, appOrigin: string | null): Promise<LoginStart> {
		const transaction = await this.consumeTransaction(callback);
		const redirectUri = ssoRedirectUri(appOrigin);
		try {
			return await this.login(transaction, callback.code, redirectUri);
		} catch (error) {
			if (error instanceof DomainError)
				await recordAuditLog(
					this.repositories.auditLogs,
					{
						tenantId: transaction.tenantId,
						actorUserId: null,
						action: "sso.login_failed",
						targetType: "sso",
						targetId: transaction.tenantId,
						targetLabel: error.code,
					},
					this.clock,
				);
			throw error;
		}
	}

	private async consumeTransaction(callback: SsoCallback): Promise<SsoTransaction> {
		const { transactions } = this.store();
		const now = this.clock.now();
		if (callback.state === null || callback.browserToken === null) throw new DomainError("sso_state_invalid");
		const transaction = await transactions.findByStateHash(await hashSecretToken(callback.state));
		if (!transaction || transaction.usedAt !== null || Date.parse(transaction.expiresAt) <= now.getTime()) throw new DomainError("sso_state_invalid");
		if (transaction.browserHash !== (await hashSecretToken(callback.browserToken))) throw new DomainError("sso_state_invalid");
		if (!(await transactions.markUsed(transaction.id, now.toISOString()))) throw new DomainError("sso_state_invalid");
		return transaction;
	}

	private async login(transaction: SsoTransaction, code: string | null, redirectUri: string): Promise<LoginStart> {
		const { configurations } = this.store();
		const configuration = await configurations.find(transaction.tenantId);
		if (!configuration) throw new DomainError("sso_not_configured");
		const tenant = await this.repositories.tenants.findByIdOrSlug(transaction.tenantId);
		if (!tenant || tenant.status === "suspended") throw new DomainError("sso_user_not_allowed");
		const metadata = await this.provider.discover(configuration.issuer);
		const claims = await this.verifiedClaims(configuration, metadata, transaction, code, redirectUri);
		const email = requireVerifiedEmail(claims);
		if (emailDomainOf(email) !== configuration.emailDomain) throw new DomainError("sso_user_not_allowed");
		const user = await this.repositories.users.findByEmail(email);
		if (!user || user.tenantId !== tenant.id || (user.status !== "active" && user.status !== "invited")) throw new DomainError("sso_user_not_allowed");
		const sessions = new SessionUseCase(this.repositories, this.clock);
		if (user.status === "invited") {
			if (transaction.consentedAt === null) throw new DomainError("sso_consent_required");
			await this.repositories.users.update({ ...user, status: "active", consentedAt: transaction.consentedAt });
			await this.repositories.invitations.markAllUsedByUser(user.id, this.clock.now().toISOString());
		}
		const current = await sessions.currentUserOf(user.id);
		if (!current) throw new DomainError("sso_user_not_allowed");
		await recordAuditLog(
			this.repositories.auditLogs,
			{ tenantId: tenant.id, actorUserId: user.id, action: "sso.login_succeeded", targetType: "user", targetId: user.id, targetLabel: user.name },
			this.clock,
		);
		return sessions.beginSession(current);
	}

	private async verifiedClaims(
		configuration: TenantSsoConfiguration,
		metadata: OpenIdProviderMetadata,
		transaction: SsoTransaction,
		code: string | null,
		redirectUri: string,
	) {
		if (code === null) throw new DomainError("sso_token_invalid");
		const clientSecret = await this.secretCipher.decrypt(configuration.clientSecretCiphertext);
		const codeVerifier = await this.secretCipher.decrypt(transaction.codeVerifierCiphertext);
		const idToken = await this.provider.exchangeCode({ metadata, clientId: configuration.clientId, clientSecret, code, redirectUri, codeVerifier });
		const claims = await this.provider.verifyIdToken({ metadata, clientId: configuration.clientId, idToken, now: this.clock.now() });
		if (typeof claims.nonce !== "string" || (await hashSecretToken(claims.nonce)) !== transaction.nonceHash) throw new DomainError("sso_token_invalid");
		return claims;
	}

	private store() {
		const configurations = this.repositories.tenantSsoConfigurations;
		const transactions = this.repositories.ssoTransactions;
		if (!configurations || !transactions) throw new Error("SSO repositories are not configured");
		return { configurations, transactions };
	}
}
