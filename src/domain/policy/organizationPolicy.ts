import type { Actor } from "../entity/Actor";
export const expandOrganizationIds = (roots: string[], orgs: { id: string; parentOrganizationId: string | null }[]) => {
	const out: string[] = [];
	const add = (id: string) => {
		if (out.includes(id)) return;
		out.push(id);
		orgs
			.filter((o) => o.parentOrganizationId === id)
			.forEach((o) => {
				add(o.id);
			});
	};
	roots.forEach(add);
	return out;
};
export const wouldCreateOrganizationCycle = (id: string, parent: string | null, orgs: { id: string; parentOrganizationId: string | null }[]) => {
	if (!parent) return false;
	let current: string | null = parent;
	const seen = new Set<string>();
	while (current) {
		if (current === id) return true;
		if (seen.has(current)) return true;
		seen.add(current);
		current = orgs.find((o) => o.id === current)?.parentOrganizationId || null;
	}
	return false;
};
export const canViewOrganizationScoped = (a: Actor, t: string, ids: string[]) => {
	if (!a.isSuperAdmin && a.tenantId !== t) return false;
	if (a.isSuperAdmin || a.roles.some((r) => r.isOwner) || ids.length === 0) return true;
	return ids.some((id) => a.viewableOrganizationIds.includes(id));
};
