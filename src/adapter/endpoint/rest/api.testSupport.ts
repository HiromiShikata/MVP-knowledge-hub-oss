import { SELF } from "cloudflare:test";

export const jsonRequest = (path: string, method = "GET", body?: unknown, cookie?: string, clientAddress: string = crypto.randomUUID()) =>
	new Request(`https://test.invalid${path}`, {
		method,
		headers: {
			...(body === undefined ? {} : { "content-type": "application/json" }),
			...(cookie === undefined ? {} : { cookie }),
			"cf-connecting-ip": clientAddress,
		},
		body: body === undefined ? undefined : JSON.stringify(body),
	});

export const responseJson = async <T>(response: Response) => response.json() as Promise<T>;

export const sessionCookie = (response: Response) => {
	const setCookie = response.headers.get("set-cookie");
	if (!setCookie) throw new Error("session cookie missing");
	return setCookie.split(";", 1)[0];
};

export const login = async (email: string, password: string) => {
	const response = await SELF.fetch(jsonRequest("/api/sessions", "POST", { email, password }));
	return { response, cookie: response.status === 201 ? sessionCookie(response) : null };
};

export const requestAs = (path: string, method: string, body: unknown, cookie: string) => SELF.fetch(jsonRequest(path, method, body, cookie));
