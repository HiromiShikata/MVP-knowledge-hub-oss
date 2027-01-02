import type { Tenant } from "../../../domain/entity/Tenant";
import { isContractEndEnabled } from "../../../domain/policy/tenantDataPolicy";
import type { Clock } from "../../../domain/usecase/adapter-interface/Clock";
import type { Repositories } from "../../../domain/usecase/adapter-interface/Repositories";
import { unavailableSecretCipher } from "../../../domain/usecase/adapter-interface/SecretCipher";
import type { CurrentUser } from "../../../domain/usecase/CurrentUser";
import { DomainError } from "../../../domain/usecase/DomainError";
import type { Input } from "../../../domain/usecase/input";
import { OrganizationImportUseCase } from "../../../domain/usecase/OrganizationImportUseCase";
import { OrganizationUseCase } from "../../../domain/usecase/OrganizationUseCase";
import { RoleUseCase } from "../../../domain/usecase/RoleUseCase";
import { SsoConfigurationUseCase } from "../../../domain/usecase/SsoConfigurationUseCase";
import { TenantDataExportUseCase } from "../../../domain/usecase/TenantDataExportUseCase";
import { TenantUseCase } from "../../../domain/usecase/TenantUseCase";
import { TwoFactorUseCase } from "../../../domain/usecase/TwoFactorUseCase";
import { UserImportUseCase } from "../../../domain/usecase/UserImportUseCase";
import { UserUseCase } from "../../../domain/usecase/UserUseCase";
import { WebCryptoAesGcmSecretCipher } from "../../crypto/WebCryptoAesGcmSecretCipher";
import { tenantExportZipStream } from "../../export/tenantExportZip";
import { D1TenantDataRepository } from "../../repository/D1TenantDataRepository";
import { json, noContent, pageParameters } from "./http";
import type { ApiEnvironment } from "./index";
import { knowledgeRoutes } from "./knowledgeRoutes";

export type TenantRequest = {
	repositories: Repositories;
	clock: Clock;
	current: CurrentUser;
	tenant: Tenant;
	url: URL;
	input: Input;
	resourceId: string;
	environment: ApiEnvironment;
};

export type TenantRoute = [method: string, pattern: RegExp, handle: (request: TenantRequest) => Promise<Response>];
type Route = TenantRoute;

const paged = <Item>(url: URL, items: Item[]) => {
	const { limit, offset } = pageParameters(url);
	return json({ items: items.slice(offset, offset + limit), total: items.length });
};

export const tenantRoutes: Route[] = [
	[
		"GET",
		/^sso$/,
		async ({ repositories, clock, current, tenant, environment }) =>
			json(
				await new SsoConfigurationUseCase(repositories, clock, new WebCryptoAesGcmSecretCipher(() => environment.SECRET_ENCRYPTION_KEY)).getConfiguration(
					current,
					tenant,
				),
			),
	],
	[
		"PUT",
		/^sso$/,
		async ({ repositories, clock, current, tenant, input, environment }) =>
			json(
				await new SsoConfigurationUseCase(repositories, clock, new WebCryptoAesGcmSecretCipher(() => environment.SECRET_ENCRYPTION_KEY)).saveConfiguration(
					current,
					tenant,
					input,
				),
			),
	],
	[
		"GET",
		/^two-factor-policy$/,
		async ({ repositories, clock, current, tenant }) =>
			json(await new TwoFactorUseCase(repositories, unavailableSecretCipher, clock).getPolicy(current, tenant)),
	],
	[
		"PUT",
		/^two-factor-policy$/,
		async ({ repositories, clock, current, tenant, input, environment }) =>
			json(
				await new TwoFactorUseCase(repositories, new WebCryptoAesGcmSecretCipher(() => environment.SECRET_ENCRYPTION_KEY), clock).updatePolicy(
					current,
					tenant,
					input,
				),
			),
	],
	[
		"DELETE",
		/^users\/([^/]+)\/two-factor$/,
		async ({ repositories, clock, current, tenant, resourceId }) => {
			await new TwoFactorUseCase(repositories, unavailableSecretCipher, clock).resetByOwner(current, tenant, resourceId);
			return noContent();
		},
	],
	["GET", /^$/, async ({ repositories, clock, current, tenant }) => json(await new TenantUseCase(repositories, clock).get(current, tenant))],
	[
		"PUT",
		/^status$/,
		async ({ repositories, clock, current, tenant, input }) => json(await new TenantUseCase(repositories, clock).updateStatus(current, tenant, input)),
	],
	[
		"POST",
		/^owner-invitations$/,
		async ({ repositories, clock, current, tenant, input }) => json(await new UserUseCase(repositories, clock).createOwner(current, tenant, input), 201),
	],
	["GET", /^settings$/, async ({ repositories, clock, current, tenant }) => json(new TenantUseCase(repositories, clock).getSettings(current, tenant))],
	[
		"PUT",
		/^settings$/,
		async ({ repositories, clock, current, tenant, input }) => json(await new TenantUseCase(repositories, clock).updateSettings(current, tenant, input)),
	],
	[
		"GET",
		/^audit-logs$/,
		async ({ repositories, clock, current, tenant, url }) => {
			const { limit, offset } = pageParameters(url);
			return json(await new TenantUseCase(repositories, clock).listAuditLogs(current, tenant, limit, offset));
		},
	],
	["GET", /^summary$/, async ({ repositories, clock, tenant }) => json(await new TenantUseCase(repositories, clock).summary(tenant))],
	[
		"GET",
		/^data-export$/,
		async ({ repositories, clock, current, tenant, environment }) => {
			if (!isContractEndEnabled(environment.CONTRACT_END_ENABLED)) throw new DomainError("not_found");
			const usecase = new TenantDataExportUseCase(new D1TenantDataRepository(environment.DB), repositories.auditLogs, clock);
			return new Response(tenantExportZipStream(await usecase.start(current, tenant)), {
				headers: {
					"content-type": "application/zip",
					"content-disposition": 'attachment; filename="tenant-data-export.zip"',
					"cache-control": "no-store",
					"x-content-type-options": "nosniff",
				},
			});
		},
	],
	["GET", /^users$/, async ({ repositories, clock, current, tenant, url }) => paged(url, await new UserUseCase(repositories, clock).list(current, tenant))],
	[
		"POST",
		/^users$/,
		async ({ repositories, clock, current, tenant, input }) => json(await new UserUseCase(repositories, clock).create(current, tenant, input), 201),
	],
	[
		"POST",
		/^user-imports$/,
		async ({ repositories, clock, current, tenant, input }) => json(await new UserImportUseCase(repositories, clock).create(current, tenant, input)),
	],
	[
		"POST",
		/^users\/([^/]+)\/invitations$/,
		async ({ repositories, clock, current, tenant, resourceId }) =>
			json(await new UserUseCase(repositories, clock).reissueInvitation(current, tenant, resourceId), 201),
	],
	[
		"PUT",
		/^users\/([^/]+)\/status$/,
		async ({ repositories, clock, current, tenant, resourceId, input }) =>
			json(await new UserUseCase(repositories, clock).updateStatus(current, tenant, resourceId, input)),
	],
	[
		"PUT",
		/^users\/([^/]+)\/roles$/,
		async ({ repositories, clock, current, tenant, resourceId, input }) =>
			json(await new UserUseCase(repositories, clock).updateRoles(current, tenant, resourceId, input)),
	],
	[
		"PUT",
		/^users\/([^/]+)\/organizations$/,
		async ({ repositories, clock, current, tenant, resourceId, input }) =>
			json(await new UserUseCase(repositories, clock).updateOrganizations(current, tenant, resourceId, input)),
	],
	["GET", /^roles$/, async ({ repositories, clock, current, tenant, url }) => paged(url, await new RoleUseCase(repositories, clock).list(current, tenant))],
	[
		"GET",
		/^roles\/([^/]+)$/,
		async ({ repositories, clock, current, tenant, resourceId }) => json(await new RoleUseCase(repositories, clock).get(current, tenant, resourceId)),
	],
	[
		"POST",
		/^roles$/,
		async ({ repositories, clock, current, tenant, input }) => json(await new RoleUseCase(repositories, clock).create(current, tenant, input), 201),
	],
	[
		"PUT",
		/^roles\/([^/]+)$/,
		async ({ repositories, clock, current, tenant, resourceId, input }) =>
			json(await new RoleUseCase(repositories, clock).update(current, tenant, resourceId, input)),
	],
	[
		"GET",
		/^organizations$/,
		async ({ repositories, clock, current, tenant, url }) => paged(url, await new OrganizationUseCase(repositories, clock).list(current, tenant)),
	],
	[
		"POST",
		/^organizations$/,
		async ({ repositories, clock, current, tenant, input }) => json(await new OrganizationUseCase(repositories, clock).create(current, tenant, input), 201),
	],
	[
		"PUT",
		/^organizations\/([^/]+)$/,
		async ({ repositories, clock, current, tenant, resourceId, input }) =>
			json(await new OrganizationUseCase(repositories, clock).update(current, tenant, resourceId, input)),
	],
	[
		"DELETE",
		/^organizations\/([^/]+)$/,
		async ({ repositories, clock, current, tenant, resourceId }) => {
			await new OrganizationUseCase(repositories, clock).delete(current, tenant, resourceId);
			return noContent();
		},
	],
	[
		"POST",
		/^organization-imports$/,
		async ({ repositories, clock, current, tenant, input }) => json(await new OrganizationImportUseCase(repositories, clock).create(current, tenant, input)),
	],
	...knowledgeRoutes,
];
