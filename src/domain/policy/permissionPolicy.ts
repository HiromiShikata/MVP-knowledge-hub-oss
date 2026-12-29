import type { Actor } from "../entity/Actor";
import { type PermissionCode, permissionCodes } from "../entity/Permission";
export const actorPermissions = (actor: Actor): PermissionCode[] =>
	actor.isSuperAdmin
		? [...permissionCodes]
		: actor.roles.some((r) => r.isOwner)
			? permissionCodes.filter((p) => p !== "tenant.manage")
			: [...new Set(actor.roles.flatMap((r) => r.permissions).filter((p) => p !== "tenant.manage"))];
export const actorCan = (actor: Actor, p: PermissionCode, tenant: string) =>
	(actor.isSuperAdmin || (!!actor.tenantId && actor.tenantId === tenant)) && actorPermissions(actor).includes(p);
export const canGrantPermissions = (actor: Actor, ps: PermissionCode[], tenant: string) => ps.every((p) => p !== "tenant.manage" && actorCan(actor, p, tenant));
