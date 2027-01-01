export type QuestionQuotaPeriod = { startsAt: string; endsAt: string };

const addUtcMonths = (iso: string, months: number) => {
	const date = new Date(iso);
	const year = date.getUTCFullYear();
	const targetMonth = date.getUTCMonth() + months;
	const lastDayOfTargetMonth = new Date(Date.UTC(year, targetMonth + 1, 0)).getUTCDate();
	const shifted = new Date(date.getTime());
	shifted.setUTCFullYear(year, targetMonth, Math.min(date.getUTCDate(), lastDayOfTargetMonth));
	return shifted.toISOString();
};

export const questionQuotaPeriodOf = (currentPeriodEnd: string, now: string): QuestionQuotaPeriod =>
	Date.parse(now) < Date.parse(currentPeriodEnd)
		? { startsAt: addUtcMonths(currentPeriodEnd, -1), endsAt: currentPeriodEnd }
		: { startsAt: currentPeriodEnd, endsAt: addUtcMonths(currentPeriodEnd, 1) };
