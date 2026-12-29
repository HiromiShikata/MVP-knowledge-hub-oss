export type UserTwoFactor = {
	userId: string;
	secretCiphertext: string | null;
	pendingSecretCiphertext: string | null;
	enabledAt: string | null;
	lastTimeStep: number | null;
	failedAttemptCount: number;
	lockedUntil: string | null;
};
