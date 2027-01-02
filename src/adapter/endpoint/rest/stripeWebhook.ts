import type { Clock } from "../../../domain/usecase/adapter-interface/Clock";
import { DomainError } from "../../../domain/usecase/DomainError";
import { toBillingEvent } from "../../payment/stripe/stripeEvent";
import { verifyStripeSignature } from "../../payment/stripe/verifyStripeSignature";
import { type BillingEnvironment, billingUseCaseFor } from "./billingEndpoint";
import { json, readBoundedText } from "./http";

const maximumWebhookPayloadBytes = 1_000_000;

const parseEventJson = (payload: string): unknown => {
	try {
		return JSON.parse(payload);
	} catch {
		throw new DomainError("invalid_input");
	}
};

export const handleStripeWebhook = async (request: Request, environment: BillingEnvironment, clock: Clock) => {
	if (!environment.STRIPE_WEBHOOK_SECRET) throw new DomainError("billing_not_configured", [], { setting: "STRIPE_WEBHOOK_SECRET" });
	const payload = await readBoundedText(request, maximumWebhookPayloadBytes);
	const valid = await verifyStripeSignature({
		payload,
		header: request.headers.get("stripe-signature") ?? "",
		secret: environment.STRIPE_WEBHOOK_SECRET,
		nowSeconds: Math.floor(clock.now().getTime() / 1000),
	});
	if (!valid) throw new DomainError("invalid_webhook_signature");
	const event = toBillingEvent(parseEventJson(payload));
	if (event) await billingUseCaseFor(environment, clock).applyWebhookEvent(event);
	return json({ received: true });
};
