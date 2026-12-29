export type ErrorNotificationOccurrence = { fingerprint: string; day: string; source: string; kind: string };

export type FrequentErrorCount = { source: string; kind: string; occurrences: number };

export interface ErrorNotificationRepository {
	recordOccurrence(input: ErrorNotificationOccurrence): Promise<number>;
	claimDigest(input: { day: string; now: string }): Promise<boolean>;
	listFrequentErrors(input: { day: string; minimumOccurrences: number }): Promise<FrequentErrorCount[]>;
	listFailedDigestDays(): Promise<string[]>;
	markDigestSent(day: string): Promise<void>;
	markDigestFailed(day: string): Promise<void>;
}
