import { describe, expect, it } from "vitest";
import { isCurrentPath, navigationGroupsFor, navigationItems } from "./navigation";

describe("navigationGroupsFor", () => {
	it.each([
		{ name: "marks the home item as the current page on the home path", pathname: "/", current: true },
		{ name: "does not mark the home item on another screen", pathname: "/login", current: false },
	])("$name", ({ pathname, current }) => {
		expect(navigationGroupsFor(pathname)).toEqual([{ label: "業務", items: [{ label: "ホーム", to: "/", icon: navigationItems[0].icon, current }] }]);
	});

	it("lists only the screens that have a route, grouped under the group that holds them", () => {
		expect(navigationItems.map((item) => item.path)).toEqual(["/"]);
	});
});

describe("isCurrentPath", () => {
	it.each([
		{ name: "matches the exact path", pathname: "/knowledge", path: "/knowledge", expected: true },
		{ name: "matches a child path", pathname: "/knowledge/1", path: "/knowledge", expected: true },
		{ name: "does not match a sibling path with the same prefix", pathname: "/knowledge-new", path: "/knowledge", expected: false },
		{ name: "matches the root only on the root", pathname: "/knowledge", path: "/", expected: false },
	])("$name", ({ pathname, path, expected }) => {
		expect(isCurrentPath(pathname, path)).toBe(expected);
	});
});
