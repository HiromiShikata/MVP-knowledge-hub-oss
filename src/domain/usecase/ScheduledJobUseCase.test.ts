import { describe, expect, it } from "vitest";
import type { Clock } from "./adapter-interface/Clock";
import type { Repositories } from "./adapter-interface/Repositories";
import { type ScheduledJob, ScheduledJobUseCase } from "./ScheduledJobUseCase";

const repositories = { marker: "repositories" } as unknown as Repositories;
const clock: Clock = { now: () => new Date("2026-12-28T00:00:00.000Z") };

describe("ScheduledJobUseCase.runAll", () => {
	it("resolves without calling anything when no job is registered", async () => {
		await expect(new ScheduledJobUseCase(repositories, clock).runAll([])).resolves.toBeUndefined();
	});

	it("runs every job in registration order with the repositories and the clock", async () => {
		const calls: string[] = [];
		const jobs: ScheduledJob[] = [
			{
				name: "first",
				run: async (received, receivedClock) => {
					expect(received).toBe(repositories);
					expect(receivedClock).toBe(clock);
					calls.push("first");
				},
			},
			{
				name: "second",
				run: async () => {
					calls.push("second");
				},
			},
		];

		await new ScheduledJobUseCase(repositories, clock).runAll(jobs);

		expect(calls).toEqual(["first", "second"]);
	});

	it("keeps running later jobs after a failure and rejects with every collected failure", async () => {
		const firstError = new Error("first failed");
		const secondError = new Error("second failed");
		const calls: string[] = [];
		const jobs: ScheduledJob[] = [
			{
				name: "failing-first",
				run: async () => {
					calls.push("failing-first");
					throw firstError;
				},
			},
			{
				name: "succeeding",
				run: async () => {
					calls.push("succeeding");
				},
			},
			{
				name: "failing-last",
				run: async () => {
					calls.push("failing-last");
					throw secondError;
				},
			},
		];

		const result = await new ScheduledJobUseCase(repositories, clock).runAll(jobs).catch((error: unknown) => error);

		expect(calls).toEqual(["failing-first", "succeeding", "failing-last"]);
		expect(result).toBeInstanceOf(AggregateError);
		expect((result as AggregateError).errors).toEqual([firstError, secondError]);
		expect((result as AggregateError).message).toContain("failing-first");
		expect((result as AggregateError).message).toContain("failing-last");
	});
});
