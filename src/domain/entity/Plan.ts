export type Plan = {
	id: string;
	name: string;
	monthlyPriceYenIncludingTax: number;
	billingInterval: "month";
	questionLimitPerMonth: number;
	stripePriceId: string;
};
