import { useNavigate } from "react-router";
import { webConfig } from "../../app/config";
import { LoginForm } from "./adapter/presentation/LoginForm";
import { useSessionCreate } from "./adapter/repository/useSessionCreate";
import { sessionCreateErrorMessages } from "./domain/credential";

export const LoginPage = () => {
	const navigate = useNavigate();
	const session = useSessionCreate();
	const errorText = session.state.status === "failed" ? sessionCreateErrorMessages[session.state.errorCode] : null;
	return (
		<LoginForm
			errorText={errorText}
			isPending={session.state.status === "pending"}
			operatorName={webConfig.operatorName}
			termsUrl={webConfig.termsUrl}
			onSubmit={(credential) => {
				void session.create(credential).then((succeeded) => {
					if (succeeded) navigate("/", { replace: true });
				});
			}}
		/>
	);
};
