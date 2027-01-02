import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LoginPage } from "./index";

const jsonResponse = (status: number, body: unknown) =>
	new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const renderLogin = () =>
	render(
		<MemoryRouter initialEntries={["/login"]}>
			<Routes>
				<Route path="/login" element={<LoginPage />} />
				<Route path="/" element={<p>ホーム画面</p>} />
			</Routes>
		</MemoryRouter>,
	);

const fillAndSubmit = () => {
	fireEvent.change(screen.getByLabelText("メールアドレス"), { target: { value: "user@example.com" } });
	fireEvent.change(screen.getByLabelText("パスワード"), { target: { value: "secret" } });
	fireEvent.click(screen.getByRole("button", { name: "ログイン" }));
};

describe("LoginPage", () => {
	afterEach(() => vi.unstubAllGlobals());

	it("moves to the home screen after a successful sign-in", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn(async () => jsonResponse(201, { user: {} })),
		);
		renderLogin();
		fillAndSubmit();
		expect(await screen.findByText("ホーム画面")).toBeTruthy();
	});

	it("stays on the login screen and shows the error after a failed sign-in", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn(async () => jsonResponse(401, { error: "invalid_credentials" })),
		);
		renderLogin();
		fillAndSubmit();
		expect(await screen.findByRole("alert")).toBeTruthy();
		expect(screen.getByRole("alert").textContent).toContain("メールアドレスまたはパスワードが正しくありません");
		expect(screen.queryByText("ホーム画面")).toBeNull();
	});

	it("sends one request when the button is pressed twice while the request is pending", async () => {
		const fetchMock = vi.fn(() => new Promise<Response>(() => {}));
		vi.stubGlobal("fetch", fetchMock);
		renderLogin();
		fillAndSubmit();
		fillAndSubmit();
		await waitFor(() => expect(screen.getByRole("button", { name: "ログイン" }).hasAttribute("disabled")).toBe(true));
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});
});
