export class ApiError extends Error {
	constructor(
		readonly status: number,
		readonly code: string,
	) {
		super(code);
	}
}

export const api = async <Result>(path: string, method = "GET", body?: unknown): Promise<Result> => {
	const response = await fetch(`/api${path}`, {
		method,
		headers: body === undefined ? {} : { "content-type": "application/json" },
		body: body === undefined ? null : JSON.stringify(body),
	});
	if (response.status === 204) return null as Result;
	const data = (await response.json().catch(() => ({}))) as { error?: string };
	if (!response.ok) throw new ApiError(response.status, data.error ?? "internal_error");
	return data as Result;
};
