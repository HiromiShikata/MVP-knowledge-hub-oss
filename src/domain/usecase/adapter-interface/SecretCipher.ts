export interface SecretCipher {
	encrypt(plaintext: string): Promise<string>;
	decrypt(ciphertext: string): Promise<string>;
}

export const unavailableSecretCipher: SecretCipher = {
	encrypt: async () => {
		throw new Error("SecretCipher is not available on this path");
	},
	decrypt: async () => {
		throw new Error("SecretCipher is not available on this path");
	},
};
