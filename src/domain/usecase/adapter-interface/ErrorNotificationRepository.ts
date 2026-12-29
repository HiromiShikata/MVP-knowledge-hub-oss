export type ErrorNotificationKey = { fingerprint: string; day: string };

export interface ErrorNotificationRepository {
	claim(input: ErrorNotificationKey & { now: string; staleBefore: string }): Promise<boolean>;
	markSent(key: ErrorNotificationKey): Promise<void>;
	markFailed(key: ErrorNotificationKey): Promise<void>;
}
