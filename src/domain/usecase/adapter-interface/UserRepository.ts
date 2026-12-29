import type { AccountInvitation } from "../../entity/AccountInvitation";
import type { User } from "../../entity/User";

export type UserAssignments = { roleIds: string[]; organizationIds: string[]; viewableOrganizationIds: string[] };
export type UserWithAssignments = User & UserAssignments;
export type UserImportChange = {
	created: { user: User; assignments: UserAssignments; invitation: AccountInvitation }[];
	updated: { user: User; assignments: UserAssignments }[];
};

export interface UserRepository {
	findById(id: string): Promise<UserWithAssignments | null>;
	findByEmail(email: string): Promise<UserWithAssignments | null>;
	listByTenant(tenantId: string): Promise<UserWithAssignments[]>;
	listAll(): Promise<UserWithAssignments[]>;
	insert(user: User, assignments: UserAssignments): Promise<void>;
	update(user: User): Promise<void>;
	replaceAssignments(userId: string, assignments: UserAssignments): Promise<void>;
	saveImport(change: UserImportChange): Promise<void>;
}
