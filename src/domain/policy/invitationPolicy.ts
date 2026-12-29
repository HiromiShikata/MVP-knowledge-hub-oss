export const invitationExpiresAt = (createdAt: Date) => new Date(createdAt.getTime() + 7 * 24 * 60 * 60 * 1000);
export const invitationState = (i: { expiresAt: string; usedAt: string | null }, now: Date): "usable" | "used" | "expired" =>
	i.usedAt ? "used" : now.getTime() >= Date.parse(i.expiresAt) ? "expired" : "usable";
