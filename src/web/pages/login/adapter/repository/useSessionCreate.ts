import { useRef, useState } from "react";
import type { SessionResponse } from "../../../../../contract/api";
import { ApiError, api } from "../../../../app/api";
import type { Credential, SessionCreateErrorCode } from "../../domain/credential";

export type SessionCreateState = { status: "idle" } | { status: "pending" } | { status: "succeeded" } | { status: "failed"; errorCode: SessionCreateErrorCode };

const errorCodeOf = (error: unknown): SessionCreateErrorCode => {
	if (error instanceof ApiError) return error.code === "invalid_credentials" ? "invalid_credentials" : "internal_error";
	return "network_error";
};

export const useSessionCreate = () => {
	const [state, setState] = useState<SessionCreateState>({ status: "idle" });
	const inFlight = useRef(false);
	const create = async (credential: Credential): Promise<boolean> => {
		if (inFlight.current) return false;
		inFlight.current = true;
		setState({ status: "pending" });
		try {
			await api<SessionResponse>("/sessions", "POST", credential);
			setState({ status: "succeeded" });
			return true;
		} catch (error) {
			setState({ status: "failed", errorCode: errorCodeOf(error) });
			return false;
		} finally {
			inFlight.current = false;
		}
	};
	return { state, create };
};
