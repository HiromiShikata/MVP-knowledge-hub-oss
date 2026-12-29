import { House, type LucideIcon } from "lucide-react";
import type { AppLayoutNavigationGroup } from "../components/layout/AppLayout";

export type NavigationGroup = "業務" | "設定";

export type NavigationItem = { group: NavigationGroup; label: string; path: string; icon: LucideIcon };

// Lists only the screens whose route the app registers. A screen is added here together with its route.
export const navigationItems: NavigationItem[] = [{ group: "業務", label: "ホーム", path: "/", icon: House }];

export const navigationGroupOrder: readonly NavigationGroup[] = ["業務", "設定"];

export const isCurrentPath = (pathname: string, path: string): boolean =>
	path === "/" ? pathname === "/" : pathname === path || pathname.startsWith(`${path}/`);

export const navigationGroupsFor = (pathname: string): AppLayoutNavigationGroup[] =>
	navigationGroupOrder
		.map((group) => ({
			label: group,
			items: navigationItems
				.filter((item) => item.group === group)
				.map((item) => ({ label: item.label, to: item.path, icon: item.icon, current: isCurrentPath(pathname, item.path) })),
		}))
		.filter((group) => group.items.length > 0);
