import { describe, expect, it } from "vitest";
import { questionQuotaPeriodOf } from "./questionQuota";

const cases = [
	{
		name: "before the period end, the period is the month ending at the period end",
		currentPeriodEnd: "2027-01-28T12:00:00.000Z",
		now: "2026-12-28T12:00:00.000Z",
		startsAt: "2026-12-28T12:00:00.000Z",
		endsAt: "2027-01-28T12:00:00.000Z",
	},
	{
		name: "before the period end, a start day past the end of February is clamped",
		currentPeriodEnd: "2027-03-31T00:00:00.000Z",
		now: "2027-03-01T00:00:00.000Z",
		startsAt: "2027-02-28T00:00:00.000Z",
		endsAt: "2027-03-31T00:00:00.000Z",
	},
	{
		name: "before the period end, a start day on the 31st in a leap February is clamped to the 29th",
		currentPeriodEnd: "2028-03-31T00:00:00.000Z",
		now: "2028-03-01T00:00:00.000Z",
		startsAt: "2028-02-29T00:00:00.000Z",
		endsAt: "2028-03-31T00:00:00.000Z",
	},
	{
		name: "before the period end, the start rolls back over the year boundary",
		currentPeriodEnd: "2027-01-15T00:00:00.000Z",
		now: "2026-12-31T00:00:00.000Z",
		startsAt: "2026-12-15T00:00:00.000Z",
		endsAt: "2027-01-15T00:00:00.000Z",
	},
	{
		name: "at the period end, the period starts at the period end",
		currentPeriodEnd: "2027-01-28T12:00:00.000Z",
		now: "2027-01-28T12:00:00.000Z",
		startsAt: "2027-01-28T12:00:00.000Z",
		endsAt: "2027-02-28T12:00:00.000Z",
	},
	{
		name: "after the period end, an end day on the 31st is clamped to the last day of the next month",
		currentPeriodEnd: "2027-01-31T00:00:00.000Z",
		now: "2027-02-15T00:00:00.000Z",
		startsAt: "2027-01-31T00:00:00.000Z",
		endsAt: "2027-02-28T00:00:00.000Z",
	},
	{
		name: "after the period end, an end day on the 31st in January is clamped to the 29th in a leap February",
		currentPeriodEnd: "2028-01-31T00:00:00.000Z",
		now: "2028-01-31T00:00:00.000Z",
		startsAt: "2028-01-31T00:00:00.000Z",
		endsAt: "2028-02-29T00:00:00.000Z",
	},
	{
		name: "after the period end, the end rolls forward over the year boundary",
		currentPeriodEnd: "2026-12-15T00:00:00.000Z",
		now: "2027-01-01T00:00:00.000Z",
		startsAt: "2026-12-15T00:00:00.000Z",
		endsAt: "2027-01-15T00:00:00.000Z",
	},
];

describe("questionQuotaPeriodOf", () => {
	it("returns the quota period for every case", () => {
		for (const { name, currentPeriodEnd, now, startsAt, endsAt } of cases) {
			expect({ name, period: questionQuotaPeriodOf(currentPeriodEnd, now) }).toEqual({ name, period: { startsAt, endsAt } });
		}
	});
});
