import type { SecretCipher } from "../../domain/usecase/adapter-interface/SecretCipher";

const encode = (value: Uint8Array) => btoa(String.fromCharCode(...value));
const decode = (value: string) => Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
export class WebCryptoAesGcmSecretCipher implements SecretCipher {
	constructor(private readonly readKeyBase64: () => string | undefined) {}
	private async key() {
		const value = this.readKeyBase64();
		if (!value) throw new Error("SECRET_ENCRYPTION_KEY is not set");
		const bytes = decode(value);
		if (bytes.length !== 32) throw new Error("SECRET_ENCRYPTION_KEY must be 32 bytes");
		return crypto.subtle.importKey("raw", bytes, "AES-GCM", false, ["encrypt", "decrypt"]);
	}
	async encrypt(plaintext: string) {
		const iv = crypto.getRandomValues(new Uint8Array(12));
		const encrypted = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await this.key(), new TextEncoder().encode(plaintext)));
		return `v1.${encode(iv)}.${encode(encrypted)}`;
	}
	async decrypt(ciphertext: string) {
		const parts = ciphertext.split(".");
		if (parts.length !== 3 || parts[0] !== "v1") throw new Error("Invalid ciphertext");
		const plaintext = await crypto.subtle.decrypt({ name: "AES-GCM", iv: decode(parts[1]) }, await this.key(), decode(parts[2]));
		return new TextDecoder().decode(plaintext);
	}
}
