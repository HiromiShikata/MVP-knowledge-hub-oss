import { describe, expect, it } from "vitest";
import { WebCryptoAesGcmSecretCipher } from "./WebCryptoAesGcmSecretCipher";

const key = btoa(String.fromCharCode(...new Uint8Array(32).fill(7)));

describe("WebCryptoAesGcmSecretCipher", () => {
	it("round-trips plaintext and uses the v1 twelve-byte-IV format", async () => {
		const cipher = new WebCryptoAesGcmSecretCipher(() => key);
		const ciphertext = await cipher.encrypt("pending TOTP secret");
		expect(ciphertext).toMatch(/^v1\.[A-Za-z0-9+/]+=*\.[A-Za-z0-9+/]+=*$/);
		expect(atob(ciphertext.split(".")[1])).toHaveLength(12);
		expect(await cipher.decrypt(ciphertext)).toBe("pending TOTP secret");
	});

	it("uses a fresh IV for each encryption", async () => {
		const cipher = new WebCryptoAesGcmSecretCipher(() => key);
		expect(await cipher.encrypt("same")).not.toBe(await cipher.encrypt("same"));
	});

	it.each([
		[undefined, "SECRET_ENCRYPTION_KEY is not set"],
		["", "SECRET_ENCRYPTION_KEY is not set"],
		[btoa("short"), "SECRET_ENCRYPTION_KEY must be 32 bytes"],
	])("rejects an unusable key when used, not at construction: %s", async (value, message) => {
		const cipher = new WebCryptoAesGcmSecretCipher(() => value);
		expect(() => cipher).not.toThrow();
		await expect(cipher.encrypt("secret")).rejects.toThrow(message);
		await expect(cipher.decrypt("v1.invalid.invalid")).rejects.toThrow(message);
	});
});
