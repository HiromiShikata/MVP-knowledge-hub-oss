export type FetchableUrlCheck = { ok: true; url: URL } | { ok: false; reason: string };

const maximumUrlLength = 2048;
const internalHostSuffixes = [".localhost", ".local", ".internal", ".localdomain", ".home.arpa"];

export const checkFetchableUrl = (text: unknown): FetchableUrlCheck => {
	if (typeof text !== "string" || text.trim() === "" || text.length > maximumUrlLength) return { ok: false, reason: "invalid_url" };
	if (!URL.canParse(text.trim())) return { ok: false, reason: "invalid_url" };
	const url = new URL(text.trim());
	if (url.protocol !== "http:" && url.protocol !== "https:") return { ok: false, reason: "scheme" };
	if (url.username !== "" || url.password !== "") return { ok: false, reason: "credentials" };
	if (url.port !== "") return { ok: false, reason: "port" };
	const host = url.hostname.toLowerCase().replace(/\.$/, "");
	if (host === "" || host.includes(":") || host.startsWith("[")) return { ok: false, reason: "address" };
	if (host === "localhost" || internalHostSuffixes.some((suffix) => host.endsWith(suffix))) return { ok: false, reason: "internal_host" };
	if (/^[0-9.]+$/.test(host) || !host.includes(".")) return { ok: false, reason: "address" };
	return { ok: true, url };
};
