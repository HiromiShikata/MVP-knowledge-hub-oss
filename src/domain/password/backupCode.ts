const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export const backupCodeCount = 10;
const hex = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
export const generateBackupCodes = () =>
	Array.from({ length: backupCodeCount }, () => {
		const bytes = crypto.getRandomValues(new Uint8Array(16));
		let value = "";
		for (const byte of bytes) value += alphabet[byte & 31];
		return `${value.slice(0, 4)}-${value.slice(4, 8)}-${value.slice(8, 12)}-${value.slice(12)}`;
	});
export const normalizeBackupCode = (code: string) => code.replace(/[\s-]/g, "").toUpperCase();
export const hashBackupCode = async (code: string) =>
	hex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(normalizeBackupCode(code)))));
