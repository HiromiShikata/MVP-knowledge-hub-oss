import { describe, expect, it } from "vitest";
import type { SignUpRequest } from "../entity/SignUpRequest";
import type { Clock } from "./adapter-interface/Clock";
import type { SignUpAttemptRepository, SignUpRequestRepository } from "./adapter-interface/SignUpRepositories";
import { SignUpRecordCleanupUseCase } from "./SignUpRecordCleanupUseCase";

const now = "2027-01-01T12:00:00.000Z";
const since = "2026-12-31T12:00:00.000Z";
const clock: Clock = { now: () => new Date(now) };

const request = (id: string, expiresAt: string, usedAt: string | null): SignUpRequest => ({
	id,
	companyName: "Example Company",
	name: "Example Owner",
	email: `${id}@example.test`,
	passwordHash: "password-hash",
	tokenHash: `${id}-token`,
	termsVersion: "2026-12-29",
	consentedAt: "2027-01-01T11:00:00.000Z",
	expiresAt,
	usedAt,
	tenantId: usedAt === null ? null : `${id}-tenant`,
	createdAt: "2027-01-01T11:00:00.000Z",
});

type Attempt = { id: string; keyHash: string; createdAt: string };

class InMemorySignUpRequestRepository implements SignUpRequestRepository {
	public readonly receivedNow: string[] = [];

	constructor(public records: SignUpRequest[]) {}

	async deleteExpiredUnconfirmed(nowValue: string): Promise<void> {
		this.receivedNow.push(nowValue);
		this.records = this.records.filter((record) => record.usedAt !== null || record.expiresAt > nowValue);
	}

	findByTokenHash(): Promise<SignUpRequest | null> {
		throw new Error("not used by this test");
	}

	insert(): Promise<void> {
		throw new Error("not used by this test");
	}

	delete(): Promise<void> {
		throw new Error("not used by this test");
	}

	complete(): Promise<boolean> {
		throw new Error("not used by this test");
	}
}

class InMemorySignUpAttemptRepository implements SignUpAttemptRepository {
	public readonly receivedSince: string[] = [];

	constructor(public records: Attempt[]) {}

	async deleteCreatedBefore(createdBefore: string): Promise<void> {
		this.receivedSince.push(createdBefore);
		this.records = this.records.filter((record) => record.createdAt >= createdBefore);
	}

	countSince(): Promise<number> {
		throw new Error("not used by this test");
	}

	insert(): Promise<void> {
		throw new Error("not used by this test");
	}
}

describe("SignUpRecordCleanupUseCase", () => {
	it("deletes only expired unconfirmed requests and attempts created before the rate window", async () => {
		const cases = [
			{
				name: "unused request past expires_at is deleted",
				requests: [request("request-expired", "2027-01-01T11:59:59.999Z", null)],
				attempts: [],
				expectedRequestIds: [],
				expectedAttemptIds: [],
			},
			{
				name: "unused request later than now is kept",
				requests: [request("request-usable", "2027-01-01T12:00:00.001Z", null)],
				attempts: [],
				expectedRequestIds: ["request-usable"],
				expectedAttemptIds: [],
			},
			{
				name: "used request past expiry is kept",
				requests: [request("request-used", "2027-01-01T11:59:59.999Z", "2027-01-01T11:30:00.000Z")],
				attempts: [],
				expectedRequestIds: ["request-used"],
				expectedAttemptIds: [],
			},
			{
				name: "attempt older than 24 hours is deleted",
				requests: [],
				attempts: [{ id: "attempt-old", keyHash: "key", createdAt: "2026-12-31T11:59:59.999Z" }],
				expectedRequestIds: [],
				expectedAttemptIds: [],
			},
			{
				name: "attempt exactly at the 24-hour boundary is kept",
				requests: [],
				attempts: [{ id: "attempt-boundary", keyHash: "key", createdAt: since }],
				expectedRequestIds: [],
				expectedAttemptIds: ["attempt-boundary"],
			},
			{
				name: "attempt inside the window is kept",
				requests: [],
				attempts: [{ id: "attempt-recent", keyHash: "key", createdAt: "2026-12-31T12:00:00.001Z" }],
				expectedRequestIds: [],
				expectedAttemptIds: ["attempt-recent"],
			},
		];

		for (const testCase of cases) {
			const signUps = new InMemorySignUpRequestRepository(testCase.requests);
			const attempts = new InMemorySignUpAttemptRepository(testCase.attempts);
			const repositories = { signUps, attempts };

			await new SignUpRecordCleanupUseCase(repositories, clock).cleanup();

			expect(testCase.name).toBeTruthy();
			expect(signUps.receivedNow).toEqual([now]);
			expect(attempts.receivedSince).toEqual([since]);
			expect(signUps.records.map((record) => record.id)).toEqual(testCase.expectedRequestIds);
			expect(attempts.records.map((record) => record.id)).toEqual(testCase.expectedAttemptIds);
		}
	});
});
