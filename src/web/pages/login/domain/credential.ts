export type Credential = { email: string; password: string };

export type CredentialErrors = { email: "required" | "invalid" | null; password: "required" | null };

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const validateCredential = (credential: Credential): CredentialErrors => {
	const email = credential.email.trim();
	return {
		email: email === "" ? "required" : emailPattern.test(email) ? null : "invalid",
		password: credential.password === "" ? "required" : null,
	};
};

export type SessionCreateErrorCode = "invalid_credentials" | "network_error" | "internal_error";

export const sessionCreateErrorMessages: Record<SessionCreateErrorCode, string> = {
	invalid_credentials: "メールアドレスまたはパスワードが正しくありません",
	network_error: "通信できませんでした。通信環境を確かめて、もう一度お試しください",
	internal_error: "ログインできませんでした。時間をおいて、もう一度お試しください",
};
