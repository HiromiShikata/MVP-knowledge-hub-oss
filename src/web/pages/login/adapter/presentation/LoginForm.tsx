import { KeyRound, LogIn } from "lucide-react";
import { type FormEvent, useState } from "react";
import { productName } from "../../../../app/config";
import { Alert } from "../../../../components/ui/alert";
import { Button } from "../../../../components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../../../../components/ui/card";
import { FormField } from "../../../../components/ui/form-field";
import { Input } from "../../../../components/ui/input";
import { type Credential, type CredentialErrors, validateCredential } from "../../domain/credential";

export type LoginFormProps = {
	errorText: string | null;
	isPending: boolean;
	operatorName?: string;
	termsUrl?: string;
	onSubmit: (credential: Credential) => void;
};

const requiredText = "入力してください";
const invalidText = "形式が違います";

const messageOf = (errors: CredentialErrors) => ({
	email: errors.email === "required" ? requiredText : errors.email === "invalid" ? invalidText : null,
	password: errors.password === "required" ? requiredText : null,
});

export const LoginForm = ({ errorText, isPending, operatorName, termsUrl, onSubmit }: LoginFormProps) => {
	const [credential, setCredential] = useState<Credential>({ email: "", password: "" });
	const [errors, setErrors] = useState<CredentialErrors>({ email: null, password: null });
	const messages = messageOf(errors);
	const submit = (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		const nextErrors = validateCredential(credential);
		setErrors(nextErrors);
		if (nextErrors.email || nextErrors.password) return;
		onSubmit({ email: credential.email.trim(), password: credential.password });
	};
	return (
		<div className="grid min-h-dvh grid-rows-[56px_1fr_auto] bg-white text-ink-900">
			<header className="flex items-center border-b border-line px-4">
				<span className="font-heading text-base">{productName}</span>
			</header>
			<main className="grid content-start justify-items-center gap-6 px-4 py-10">
				<Card className="w-full max-w-[480px]">
					<CardHeader>
						<CardTitle className="flex items-center gap-2">
							<KeyRound aria-hidden="true" className="size-4" />
							ログイン
						</CardTitle>
					</CardHeader>
					<CardContent>
						<form className="grid gap-4" onSubmit={submit} noValidate>
							{errorText ? <Alert variant="failed">{errorText}</Alert> : null}
							<FormField id="login-email" label="メールアドレス" required error={messages.email}>
								<Input
									id="login-email"
									type="email"
									autoComplete="username"
									value={credential.email}
									disabled={isPending}
									aria-invalid={messages.email ? true : undefined}
									aria-describedby={messages.email ? "login-email-error" : undefined}
									onChange={(event) => setCredential({ ...credential, email: event.target.value })}
								/>
							</FormField>
							<FormField id="login-password" label="パスワード" required error={messages.password}>
								<Input
									id="login-password"
									type="password"
									autoComplete="current-password"
									value={credential.password}
									disabled={isPending}
									aria-invalid={messages.password ? true : undefined}
									aria-describedby={messages.password ? "login-password-error" : undefined}
									onChange={(event) => setCredential({ ...credential, password: event.target.value })}
								/>
							</FormField>
							<div className="flex justify-end">
								<Button type="submit" disabled={isPending}>
									<LogIn aria-hidden="true" />
									ログイン
								</Button>
							</div>
						</form>
					</CardContent>
				</Card>
			</main>
			{operatorName || termsUrl ? (
				<footer className="flex flex-wrap justify-center gap-x-4 gap-y-2 border-t border-line px-4 py-6 text-[13px] text-grey-600">
					{operatorName ? <span>運営: {operatorName}</span> : null}
					{termsUrl ? (
						<a className="text-blue-600 underline underline-offset-4 hover:text-blue-700" href={termsUrl} target="_blank" rel="noreferrer">
							利用規約
						</a>
					) : null}
				</footer>
			) : null}
		</div>
	);
};
