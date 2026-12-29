import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { LoginForm } from "./LoginForm";

const renderForm = (overrides: Partial<Parameters<typeof LoginForm>[0]> = {}) => {
	const onSubmit = vi.fn();
	render(<LoginForm errorText={null} isPending={false} onSubmit={onSubmit} {...overrides} />);
	return {
		onSubmit,
		email: screen.getByLabelText("メールアドレス"),
		password: screen.getByLabelText("パスワード"),
		submit: screen.getByRole("button", { name: "ログイン" }),
	};
};

describe("LoginForm", () => {
	it("submits the entered address and password", () => {
		const { onSubmit, email, password, submit } = renderForm();
		fireEvent.change(email, { target: { value: "user@example.com" } });
		fireEvent.change(password, { target: { value: "secret" } });
		fireEvent.click(submit);
		expect(onSubmit).toHaveBeenCalledWith({ email: "user@example.com", password: "secret" });
	});

	it("shows a required message for each empty field and does not submit", () => {
		const { onSubmit, submit } = renderForm();
		fireEvent.click(submit);
		expect(screen.getAllByText("入力してください")).toHaveLength(2);
		expect(onSubmit).not.toHaveBeenCalled();
	});

	it("shows an invalid-format message for a malformed address and does not submit", () => {
		const { onSubmit, email, password, submit } = renderForm();
		fireEvent.change(email, { target: { value: "user@example" } });
		fireEvent.change(password, { target: { value: "secret" } });
		fireEvent.click(submit);
		expect(screen.getByText("形式が違います")).toBeTruthy();
		expect(onSubmit).not.toHaveBeenCalled();
	});

	it("shows the error text in an alert", () => {
		renderForm({ errorText: "メールアドレスまたはパスワードが正しくありません" });
		expect(screen.getByRole("alert").textContent).toContain("メールアドレスまたはパスワードが正しくありません");
	});

	it("disables the submit button and the fields while the request is pending", () => {
		const { email, password, submit } = renderForm({ isPending: true });
		expect((submit as HTMLButtonElement).disabled).toBe(true);
		expect((email as HTMLInputElement).disabled).toBe(true);
		expect((password as HTMLInputElement).disabled).toBe(true);
	});
});
