import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ShellPage } from "./index";

const jsonResponse = (status: number, body: unknown) =>
	new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const me = (permissions: string[]) => ({
	id: "user-1",
	name: "全体管理者",
	email: "super-admin@example.com",
	isSuperAdmin: false,
	isOwner: false,
	tenant: { id: "tenant-1", slug: "tenant-example", name: "サンプル株式会社" },
	permissions,
	viewableOrganizationIds: [],
});

const renderShell = (initialPath: string) =>
	render(
		<MemoryRouter initialEntries={[initialPath]}>
			<Routes>
				<Route path="/login" element={<p>ログイン画面</p>} />
				<Route element={<ShellPage />}>
					<Route path="/" element={<p>ホーム画面</p>} />
				</Route>
			</Routes>
		</MemoryRouter>,
	);

describe("ShellPage", () => {
	afterEach(() => vi.unstubAllGlobals());

	it("moves to the login screen when no session exists", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn(async () => jsonResponse(401, { error: "unauthenticated" })),
		);
		renderShell("/");
		expect(await screen.findByText("ログイン画面")).toBeTruthy();
	});

	it("lists only the screens that exist, marks the current one, and groups them", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn(async () => jsonResponse(200, me(["knowledge.read", "member.manage"]))),
		);
		renderShell("/");
		expect(await screen.findByText("ホーム画面")).toBeTruthy();
		const navigation = screen.getByRole("navigation", { name: "主要な項目" });
		expect(navigation.textContent).toContain("業務");
		expect(navigation.textContent).toContain("ホーム");
		expect(navigation.textContent).not.toContain("ユーザー");
		expect(screen.getByRole("link", { name: "ホーム" }).getAttribute("aria-current")).toBe("page");
	});

	it("ends the session and moves to the login screen on logout", async () => {
		const fetchMock = vi.fn(async (_path: string, init?: RequestInit) =>
			init?.method === "DELETE" ? new Response(null, { status: 204 }) : jsonResponse(200, me(["knowledge.read"])),
		);
		vi.stubGlobal("fetch", fetchMock);
		renderShell("/");
		fireEvent.click(await screen.findByRole("button", { name: "ログアウト" }));
		expect(await screen.findByText("ログイン画面")).toBeTruthy();
		expect(fetchMock).toHaveBeenCalledWith("/api/sessions/current", expect.objectContaining({ method: "DELETE" }));
	});
});
