import type { SignUpRequest } from "../entity/SignUpRequest";

export const currentTermsVersion = "2026-12-29";
export const signUpConfirmationLifetimeMilliseconds = 24 * 60 * 60 * 1000;
export const signUpRateWindowMilliseconds = 24 * 60 * 60 * 1000;
export const maximumSignUpRequestsPerEmailPerDay = 3;
export const maximumSignUpRequestsPerClientPerDay = 10;

export const signUpConfirmationExpiresAt = (requestedAt: Date) => new Date(requestedAt.getTime() + signUpConfirmationLifetimeMilliseconds);

export type SignUpConfirmationState = "usable" | "used" | "expired";

export const signUpConfirmationState = (request: Pick<SignUpRequest, "expiresAt" | "usedAt" | "passwordHash">, now: Date): SignUpConfirmationState => {
	if (request.usedAt !== null || request.passwordHash === null) return "used";
	return now.getTime() >= Date.parse(request.expiresAt) ? "expired" : "usable";
};
