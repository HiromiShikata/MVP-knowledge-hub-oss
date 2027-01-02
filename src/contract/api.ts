import type { MeResponse } from "../domain/usecase/output";

export type {
	AuditAction,
	AuditLogResponse,
	ImportRowError,
	InvitationDetailResponse,
	InvitationResponse,
	MeResponse,
	NamedReference,
	OrganizationImportResponse,
	OrganizationResponse,
	OwnerStatus,
	RoleResponse,
	SettingsResponse,
	SummaryResponse,
	TenantResponse,
	UserImportResponse,
	UserResponse,
} from "../domain/usecase/output";
export type SessionResponse = { user: MeResponse };

type ApiValidator = (value: unknown, path: string) => string[];

const objectValidator = (fields: Record<string, ApiValidator>, value: unknown, path: string): string[] => {
	if (typeof value !== "object" || value === null || Array.isArray(value)) return [`${path} must be an object`];
	const objectValue = value as Record<string, unknown>;
	const errors = Object.keys(objectValue)
		.filter((key) => !(key in fields))
		.map((key) => `${path}.${key} is not declared`);
	for (const [field, validator] of Object.entries(fields)) errors.push(...validator(objectValue[field], `${path}.${field}`));
	return errors;
};

const stringValidator: ApiValidator = (value, path) => (typeof value === "string" ? [] : [`${path} must be a string`]);
const numberValidator: ApiValidator = (value, path) => (typeof value === "number" && Number.isFinite(value) ? [] : [`${path} must be a number`]);
const booleanValidator: ApiValidator = (value, path) => (typeof value === "boolean" ? [] : [`${path} must be a boolean`]);
const nullableStringValidator: ApiValidator = (value, path) => (value === null ? [] : stringValidator(value, path));
const literalValidator =
	(values: readonly string[]): ApiValidator =>
	(value, path) =>
		typeof value === "string" && values.includes(value) ? [] : [`${path} must be one of ${values.join(", ")}`];
const arrayValidator =
	(itemValidator: ApiValidator): ApiValidator =>
	(value, path) => {
		if (!Array.isArray(value)) return [`${path} must be an array`];
		return value.flatMap((item, index) => itemValidator(item, `${path}[${index}]`));
	};
const objectShape =
	(fields: Record<string, ApiValidator>): ApiValidator =>
	(value, path) =>
		objectValidator(fields, value, path);

const namedReferenceValidator = objectShape({ id: stringValidator, name: stringValidator });
const roleValidator = objectShape({ id: stringValidator, name: stringValidator, isOwner: booleanValidator });
const meValidator = objectShape({
	id: stringValidator,
	name: stringValidator,
	email: stringValidator,
	isSuperAdmin: booleanValidator,
	isOwner: booleanValidator,
	tenant: (value, path) => (value === null ? [] : objectShape({ id: stringValidator, slug: stringValidator, name: stringValidator })(value, path)),
	permissions: arrayValidator(stringValidator),
	viewableOrganizationIds: arrayValidator(stringValidator),
});
const userValidator = objectShape({
	id: stringValidator,
	name: stringValidator,
	email: stringValidator,
	status: literalValidator(["invited", "active", "disabled"]),
	tenantName: stringValidator,
	roles: arrayValidator(roleValidator),
	organizations: arrayValidator(namedReferenceValidator),
	viewableOrganizations: arrayValidator(namedReferenceValidator),
});
const invitedUserValidator = objectShape({
	id: stringValidator,
	name: stringValidator,
	email: stringValidator,
	status: literalValidator(["invited", "active", "disabled"]),
});
const tenantValidator = objectShape({
	id: stringValidator,
	slug: stringValidator,
	name: stringValidator,
	websiteUrl: nullableStringValidator,
	status: literalValidator(["active", "suspended"]),
	createdAt: stringValidator,
	ownerStatus: literalValidator(["none", "invited", "active"]),
	userCount: numberValidator,
});
const pagedValidator = (itemValidator: ApiValidator): ApiValidator => objectShape({ items: arrayValidator(itemValidator), total: numberValidator });
const invitationValidator = objectShape({ invitationPath: stringValidator, expiresAt: stringValidator });
const invitationDetailValidator = objectShape({ tenantName: stringValidator, name: stringValidator, email: stringValidator });
const roleDetailValidator = objectShape({
	id: stringValidator,
	name: stringValidator,
	isOwner: booleanValidator,
	permissions: arrayValidator(stringValidator),
	userCount: numberValidator,
});
const roleMutationValidator = objectShape({ id: stringValidator, name: stringValidator, permissions: arrayValidator(stringValidator) });
const organizationValidator = objectShape({
	id: stringValidator,
	name: stringValidator,
	parentOrganizationId: nullableStringValidator,
	memberCount: numberValidator,
});
const organizationMutationValidator = objectShape({ id: stringValidator, name: stringValidator, parentOrganizationId: nullableStringValidator });
const settingsValidator = objectShape({ name: stringValidator, notificationEmail: nullableStringValidator });
const auditLogValidator = objectShape({
	id: stringValidator,
	createdAt: stringValidator,
	actorName: stringValidator,
	action: stringValidator,
	targetType: stringValidator,
	targetLabel: stringValidator,
});
const summaryValidator = objectShape({ activeUserCount: numberValidator, invitedUserCount: numberValidator, roleCount: numberValidator });
const importRowErrorValidator = objectShape({ line: numberValidator, code: stringValidator });
const organizationImportValidator = objectShape({ created: numberValidator, updated: numberValidator });
const userImportValidator = objectShape({
	created: arrayValidator(objectShape({ email: stringValidator, invitationPath: stringValidator })),
	updated: arrayValidator(stringValidator),
});
const nullableNumberValidator: ApiValidator = (value, path) => (value === null ? [] : numberValidator(value, path));
const knowledgeSourceFields = {
	id: stringValidator,
	organizationId: stringValidator,
	url: stringValidator,
	currentVersionNumber: nullableNumberValidator,
	lastFetchedAt: nullableStringValidator,
	createdAt: stringValidator,
};
const knowledgeSourceValidator = objectShape(knowledgeSourceFields);
const knowledgeSourceListItemValidator = objectShape({ ...knowledgeSourceFields, organizationName: stringValidator });
const knowledgeRefreshValidator = objectShape({ ...knowledgeSourceFields, changed: booleanValidator });
const knowledgeCitationValidator = objectShape({
	number: numberValidator,
	sourceId: stringValidator,
	url: stringValidator,
	title: stringValidator,
	versionNumber: numberValidator,
});
const knowledgeAnswerValidator = objectShape({
	id: stringValidator,
	status: literalValidator(["answered", "no_evidence"]),
	answer: nullableStringValidator,
	citations: arrayValidator(knowledgeCitationValidator),
	createdAt: stringValidator,
});
const knowledgeHistoryItemValidator = objectShape({
	id: stringValidator,
	question: stringValidator,
	status: literalValidator(["answered", "no_evidence"]),
	withheld: booleanValidator,
	answer: nullableStringValidator,
	citations: arrayValidator(knowledgeCitationValidator),
	createdAt: stringValidator,
});

const errorValidator = objectShape({
	error: stringValidator,
	rows: (value, path) => (value === undefined ? [] : arrayValidator(importRowErrorValidator)(value, path)),
});

const signUpSettingsValidator = objectShape({ isOpen: booleanValidator });
const signUpConfirmationValidator = objectShape({
	tenant: objectShape({ id: stringValidator, slug: stringValidator, name: stringValidator }),
	user: objectShape({ id: stringValidator, email: stringValidator }),
});

const responseValidators: Record<string, ApiValidator> = {
	"GET /api/health": objectShape({ commit: stringValidator }),
	"POST /api/sign-ups": objectShape({ status: literalValidator(["accepted"]) }),
	"POST /api/sign-up-confirmations/{token}": signUpConfirmationValidator,
	"GET /api/sign-up-settings": signUpSettingsValidator,
	"PUT /api/sign-up-settings": signUpSettingsValidator,
	"POST /api/sessions": objectShape({ user: meValidator }),
	"GET /api/invitations/{token}": invitationDetailValidator,
	"POST /api/invitations/{token}/acceptance": objectShape({ user: meValidator }),
	"POST /api/password-reset-requests": objectShape({ status: literalValidator(["accepted"]) }),
	"GET /api/me": meValidator,
	"GET /api/users": pagedValidator(userValidator),
	"GET /api/tenants": pagedValidator(tenantValidator),
	"POST /api/tenants": tenantValidator,
	"GET /api/tenants/{tenantId}": tenantValidator,
	"PUT /api/tenants/{tenantId}/status": tenantValidator,
	"POST /api/tenants/{tenantId}/owner-invitations": objectShape({ user: invitedUserValidator, invitationPath: stringValidator, expiresAt: stringValidator }),
	"GET /api/tenants/{tenantId}/settings": settingsValidator,
	"PUT /api/tenants/{tenantId}/settings": settingsValidator,
	"GET /api/tenants/{tenantId}/audit-logs": pagedValidator(auditLogValidator),
	"GET /api/tenants/{tenantId}/summary": summaryValidator,
	"GET /api/tenants/{tenantId}/users": pagedValidator(userValidator),
	"POST /api/tenants/{tenantId}/users": objectShape({ user: invitedUserValidator, invitationPath: stringValidator, expiresAt: stringValidator }),
	"POST /api/tenants/{tenantId}/user-imports": userImportValidator,
	"POST /api/tenants/{tenantId}/users/{userId}/invitations": invitationValidator,
	"PUT /api/tenants/{tenantId}/users/{userId}/status": objectShape({ id: stringValidator, status: literalValidator(["invited", "active", "disabled"]) }),
	"PUT /api/tenants/{tenantId}/users/{userId}/roles": objectShape({ id: stringValidator, roleIds: arrayValidator(stringValidator) }),
	"PUT /api/tenants/{tenantId}/users/{userId}/organizations": objectShape({
		id: stringValidator,
		organizationIds: arrayValidator(stringValidator),
		viewableOrganizationIds: arrayValidator(stringValidator),
	}),
	"GET /api/tenants/{tenantId}/roles": pagedValidator(roleDetailValidator),
	"GET /api/tenants/{tenantId}/roles/{roleId}": roleDetailValidator,
	"POST /api/tenants/{tenantId}/roles": roleMutationValidator,
	"PUT /api/tenants/{tenantId}/roles/{roleId}": roleMutationValidator,
	"GET /api/tenants/{tenantId}/organizations": pagedValidator(organizationValidator),
	"POST /api/tenants/{tenantId}/organizations": organizationMutationValidator,
	"PUT /api/tenants/{tenantId}/organizations/{organizationId}": organizationMutationValidator,
	"POST /api/tenants/{tenantId}/organization-imports": organizationImportValidator,
	"GET /api/tenants/{tenantId}/knowledge-sources": pagedValidator(knowledgeSourceListItemValidator),
	"POST /api/tenants/{tenantId}/knowledge-sources": knowledgeSourceValidator,
	"POST /api/tenants/{tenantId}/knowledge-sources/{sourceId}/refresh": knowledgeRefreshValidator,
	"GET /api/tenants/{tenantId}/knowledge-questions": pagedValidator(knowledgeHistoryItemValidator),
	"POST /api/tenants/{tenantId}/knowledge-questions": knowledgeAnswerValidator,
};

export const validateApiResponse = (endpointName: string, body: unknown): { ok: boolean; errors: string[] } => {
	const validator = typeof body === "object" && body !== null && !Array.isArray(body) && "error" in body ? errorValidator : responseValidators[endpointName];
	if (!validator) return { ok: false, errors: [`endpoint ${endpointName} is not declared`] };
	const errors = validator(body, "response");
	return { ok: errors.length === 0, errors };
};
