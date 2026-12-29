export const passwordResetLifetimeMilliseconds = 60 * 60 * 1000;
export const maximumPasswordResetRequestsPerHour = 3;

export const passwordResetExpiresAt = (createdAt: Date) => new Date(createdAt.getTime() + passwordResetLifetimeMilliseconds);

export const passwordResetState = (reset: { expiresAt: string; usedAt: string | null }, now: Date): "usable" | "used" | "expired" =>
	reset.usedAt !== null ? "used" : now.getTime() >= Date.parse(reset.expiresAt) ? "expired" : "usable";

export const isPasswordResetRequestAllowed = (recentRequestCount: number) => recentRequestCount < maximumPasswordResetRequestsPerHour;
