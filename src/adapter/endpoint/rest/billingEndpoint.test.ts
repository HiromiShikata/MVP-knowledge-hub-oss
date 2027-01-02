import { describe, expect, it } from "vitest";
import type { Clock } from "../../../domain/usecase/adapter-interface/Clock";
import { DomainError } from "../../../domain/usecase/DomainError";
import { type BillingEnvironment, stripeGatewayFor } from "./billingEndpoint";
import { errorResponse } from "./http";
import { handleStripeWebhook } from "./stripeWebhook";

const clock: Clock = { now: () => new Date("2026-12-28T12:00:00.000Z") };
const database = {} as D1Database;
const stripeSecretKey = "sk_test_value_that_must_not_leak_0123456789";
const stripeTaxRateId = "txr_test_unit";
const webhookSecret = "whsec_value_that_must_not_leak_0123456789";
const unsignedWebhook = () => new Request("https://app.example.test/api/stripe/webhook", { method: "POST", body: "{}" });

describe("billing configuration", () => {
	it.each([
		{
			name: "STRIPE_SECRET_KEY is missing",
			environment: { DB: database, STRIPE_WEBHOOK_SECRET: webhookSecret } as BillingEnvironment,
			setting: "STRIPE_SECRET_KEY",
		},
		{
			name: "STRIPE_TAX_RATE_ID is missing",
			environment: { DB: database, STRIPE_SECRET_KEY: stripeSecretKey, STRIPE_WEBHOOK_SECRET: webhookSecret } as BillingEnvironment,
			setting: "STRIPE_TAX_RATE_ID",
		},
	])("reports the missing $name as billing_not_configured naming only the setting", ({ environment, setting }) => {
		let thrown: unknown;
		try {
			stripeGatewayFor(environment);
		} catch (error) {
			thrown = error;
		}
		expect(thrown).toBeInstanceOf(DomainError);
		expect(thrown).toMatchObject({ code: "billing_not_configured", values: { setting } });
	});

	it("reports a missing STRIPE_WEBHOOK_SECRET as billing_not_configured before reading the payload", async () => {
		await expect(
			handleStripeWebhook(unsignedWebhook(), { DB: database, STRIPE_SECRET_KEY: stripeSecretKey, STRIPE_TAX_RATE_ID: stripeTaxRateId }, clock),
		).rejects.toMatchObject({
			code: "billing_not_configured",
			values: { setting: "STRIPE_WEBHOOK_SECRET" },
		});
	});

	it("answers 503 with the setting name and no secret value", async () => {
		const error = await handleStripeWebhook(
			unsignedWebhook(),
			{ DB: database, STRIPE_SECRET_KEY: stripeSecretKey, STRIPE_TAX_RATE_ID: stripeTaxRateId },
			clock,
		).catch((caught) => caught);
		const response = errorResponse(error);
		const body = await response.text();
		expect(response.status).toBe(503);
		expect(JSON.parse(body)).toEqual({ setting: "STRIPE_WEBHOOK_SECRET", error: "billing_not_configured" });
		expect(body).not.toContain(stripeSecretKey);
		expect(body).not.toContain(webhookSecret);
	});

	it("builds the Stripe gateway when the secret key and tax rate are set", () => {
		expect(stripeGatewayFor({ DB: database, STRIPE_SECRET_KEY: stripeSecretKey, STRIPE_TAX_RATE_ID: stripeTaxRateId })).toBeDefined();
	});

	it("answers 503 with STRIPE_TAX_RATE_ID when the tax rate is missing", async () => {
		let thrown: unknown;
		try {
			stripeGatewayFor({ DB: database, STRIPE_SECRET_KEY: stripeSecretKey });
		} catch (error) {
			thrown = error;
		}

		const response = errorResponse(thrown);
		expect(response.status).toBe(503);
		expect(await response.json()).toEqual({ setting: "STRIPE_TAX_RATE_ID", error: "billing_not_configured" });
	});
});
