import { useEffect, useState } from "react";
import type { MeResponse } from "../../../../../contract/api";
import { ApiError, api } from "../../../../app/api";

export type CurrentUserState = { status: "loading" } | { status: "ready"; user: MeResponse } | { status: "unauthenticated" } | { status: "failed" };

export const useCurrentUser = (): CurrentUserState => {
	const [state, setState] = useState<CurrentUserState>({ status: "loading" });
	useEffect(() => {
		let active = true;
		api<MeResponse>("/me").then(
			(user) => active && setState({ status: "ready", user }),
			(error: unknown) => {
				if (!active) return;
				setState(error instanceof ApiError && error.status === 401 ? { status: "unauthenticated" } : { status: "failed" });
			},
		);
		return () => {
			active = false;
		};
	}, []);
	return state;
};
