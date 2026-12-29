const encoder = new TextEncoder();
const hex = (bytes: Uint8Array) => Array.from(bytes, (x) => x.toString(16).padStart(2, "0")).join("");
export const hashPassword = async (password: string) => {
	const salt = crypto.getRandomValues(new Uint8Array(16));
	const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
	const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations: 100000, hash: "SHA-256" }, key, 256);
	return `pbkdf2$${hex(salt)}$${hex(new Uint8Array(bits))}`;
};
export const verifyPassword = async (password: string, stored: string) => {
	const [kind, saltHex, hash] = stored.split("$");
	if (kind !== "pbkdf2" || !saltHex || !hash) return false;
	const salt = new Uint8Array(saltHex.match(/../g)?.map((x) => parseInt(x, 16)) ?? []);
	const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
	const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations: 100000, hash: "SHA-256" }, key, 256);
	return hex(new Uint8Array(bits)) === hash;
};
