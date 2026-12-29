import { useState } from "react";
import { api } from "../../../../app/api";

export const useSessionDelete = () => {
	const [failed, setFailed] = useState(false);
	const remove = async (): Promise<boolean> => {
		try {
			await api<null>("/sessions/current", "DELETE");
			return true;
		} catch {
			setFailed(true);
			return false;
		}
	};
	return { failed, remove };
};
