export const totpStepSeconds = 30;
export const totpDigits = 6;
export const totpAllowedStepDrift = 1;
const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const bytesToBase32 = (bytes: Uint8Array) => {
	let out = "";
	let buffer = 0;
	let bits = 0;
	for (const byte of bytes) {
		buffer = (buffer << 8) | byte;
		bits += 8;
		while (bits >= 5) {
			bits -= 5;
			out += alphabet[(buffer >> bits) & 31];
		}
	}
	if (bits) out += alphabet[(buffer << (5 - bits)) & 31];
	return out;
};
const base32ToBytes = (value: string) => {
	let buffer = 0;
	let bits = 0;
	const out: number[] = [];
	for (const char of value.toUpperCase().replace(/=+$/, "")) {
		const index = alphabet.indexOf(char);
		if (index < 0) throw new Error("Invalid Base32 secret");
		buffer = (buffer << 5) | index;
		bits += 5;
		if (bits >= 8) {
			bits -= 8;
			out.push((buffer >> bits) & 255);
		}
	}
	return new Uint8Array(out);
};
export const generateTotpSecret = () => bytesToBase32(crypto.getRandomValues(new Uint8Array(20)));
export const totpCode = async (secretBase32: string, timeStep: number) => {
	const key = await crypto.subtle.importKey("raw", base32ToBytes(secretBase32), { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
	const bytes = new Uint8Array(8);
	let value = timeStep;
	for (let i = 7; i >= 0; i--) {
		bytes[i] = value & 255;
		value = Math.floor(value / 256);
	}
	const digest = new Uint8Array(await crypto.subtle.sign("HMAC", key, bytes));
	const offset = digest[digest.length - 1] & 15;
	const binary = ((digest[offset] & 127) << 24) | (digest[offset + 1] << 16) | (digest[offset + 2] << 8) | digest[offset + 3];
	return String(binary % 1_000_000).padStart(totpDigits, "0");
};
export const timeStepAt = (now: Date) => Math.floor(now.getTime() / 1000 / totpStepSeconds);
export const matchTotp = async (secretBase32: string, code: string, now: Date) => {
	if (!/^\d{6}$/.test(code)) return null;
	const step = timeStepAt(now);
	for (let drift = -totpAllowedStepDrift; drift <= totpAllowedStepDrift; drift++)
		if ((await totpCode(secretBase32, step + drift)) === code) return step + drift;
	return null;
};
