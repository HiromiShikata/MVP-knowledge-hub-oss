import { parseCsv } from "../csv/parseCsv";
import type { Tenant } from "../entity/Tenant";
import { prepareInvitation } from "./AccountInvitationUseCase";
import { recordAuditLog, requireAssignableOrganizations, requireGrantableRoles, requirePermission } from "./accessControl";
import type { Clock } from "./adapter-interface/Clock";
import type { Repositories } from "./adapter-interface/Repositories";
import type { UserImportChange, UserWithAssignments } from "./adapter-interface/UserRepository";
import type { CurrentUser } from "./CurrentUser";
import { DomainError } from "./DomainError";
import { type Input, isEmail } from "./input";
import type { ImportRowError, UserImportResponse } from "./output";
import { newInvitedUser, UserUseCase } from "./UserUseCase";

const headers = ["氏名", "メールアドレス", "所属組織", "閲覧可能組織", "ロール"];
const maximumRows = 500;

const splitValues = (cell: string) => [
	...new Set(
		cell
			.split(";")
			.map((value) => value.trim())
			.filter(Boolean),
	),
];

export class UserImportUseCase {
	constructor(
		private readonly repositories: Repositories,
		private readonly clock: Clock,
	) {}

	async create(current: CurrentUser, tenant: Tenant, input: Input): Promise<UserImportResponse> {
		requirePermission(current, tenant, "member.manage");
		const document = parseCsv(typeof input.csv === "string" ? input.csv : "");
		if (document.isMalformed || headers.some((header, index) => document.headers[index] !== header))
			throw new DomainError("invalid_csv", [{ line: 1, code: "invalid_header" }]);
		if (document.rows.length > maximumRows) throw new DomainError("invalid_csv", [{ line: 1, code: "too_many_rows" }]);
		const organizations = await this.repositories.organizations.listByTenant(tenant.id);
		const roles = await this.repositories.roles.listByTenant(tenant.id);
		const users = new UserUseCase(this.repositories, this.clock);
		const errors: ImportRowError[] = [];
		const change: UserImportChange = { created: [], updated: [] };
		const response: UserImportResponse = { created: [], updated: [] };
		const seen = new Set<string>();
		const idsByName = (catalog: { id: string; name: string }[], names: string[], code: string) =>
			names.map((name) => {
				const found = catalog.find((item) => item.name === name);
				if (!found) throw code;
				return found.id;
			});
		for (const { line, cells } of document.rows) {
			const [name = "", rawEmail = "", organizationCell = "", viewableCell = "", roleCell = ""] = cells;
			const email = rawEmail.toLowerCase();
			try {
				if (!name) throw "name_required";
				if (!isEmail(email)) throw "invalid_email";
				if (seen.has(email)) throw "duplicate_row";
				seen.add(email);
				const assignments = {
					organizationIds: idsByName(organizations, splitValues(organizationCell), "unknown_organization"),
					viewableOrganizationIds: idsByName(organizations, splitValues(viewableCell), "unknown_organization"),
					roleIds: idsByName(roles, splitValues(roleCell), "unknown_role"),
				};
				const existing: UserWithAssignments | null = await this.repositories.users.findByEmail(email);
				if (existing && existing.tenantId !== tenant.id) throw "email_taken";
				const user = existing ? await users.requireManageableUser(current, tenant, existing.id) : null;
				requireAssignableOrganizations(current.actor, user?.organizationIds ?? [], assignments.organizationIds);
				requireAssignableOrganizations(current.actor, user?.viewableOrganizationIds ?? [], assignments.viewableOrganizationIds);
				const previousRoleIds = user?.roleIds ?? [];
				requireGrantableRoles(
					current.actor,
					tenant.id,
					roles.filter((role) => previousRoleIds.includes(role.id) !== assignments.roleIds.includes(role.id)),
				);
				if (user) {
					if (!roles.some((role) => role.isOwner && assignments.roleIds.includes(role.id))) await users.requireAnotherActiveOwner(tenant, user);
					change.updated.push({ user: { ...user, name }, assignments });
					response.updated.push(email);
				} else {
					const created = newInvitedUser(tenant.id, name, email, this.clock);
					const invitation = await prepareInvitation(tenant.id, created.id, current.user.id, this.clock);
					change.created.push({ user: created, assignments, invitation: invitation.invitation });
					response.created.push({ email, invitationPath: invitation.response.invitationPath });
				}
			} catch (error) {
				if (typeof error === "string") errors.push({ line, code: error });
				else if (error instanceof DomainError) errors.push({ line, code: error.code });
				else throw error;
			}
		}
		if (errors.length > 0) throw new DomainError("invalid_csv", errors);
		await this.repositories.users.saveImport(change);
		await recordAuditLog(
			this.repositories.auditLogs,
			{
				tenantId: tenant.id,
				actorUserId: current.user.id,
				action: "user.imported",
				targetType: "user",
				targetId: tenant.id,
				targetLabel: `発行 ${change.created.length}件、更新 ${change.updated.length}件`,
			},
			this.clock,
		);
		return response;
	}
}
