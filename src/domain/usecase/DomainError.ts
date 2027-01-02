import type { ImportRowError } from "./output";

export type DomainErrorCode =
	| "invalid_input"
	| "invalid_csv"
	| "invalid_credentials"
	| "unauthenticated"
	| "forbidden"
	| "permission_not_held"
	| "not_found"
	| "invitation_not_found"
	| "invitation_expired"
	| "invitation_used"
	| "password_reset_not_found"
	| "password_reset_expired"
	| "password_reset_used"
	| "email_taken"
	| "slug_taken"
	| "name_taken"
	| "cannot_disable_self"
	| "last_owner"
	| "owner_role_fixed"
	| "organization_cycle"
	| "has_children"
	| "knowledge_url_rejected"
	| "knowledge_fetch_failed"
	| "source_taken"
	| "answer_unavailable"
	| "question_limit_reached"
	| "payment_required"
	| "already_subscribed"
	| "subscription_not_found"
	| "checkout_in_progress"
	| "billing_not_configured"
	| "invalid_webhook_signature"
	| "invalid_second_factor_code"
	| "second_factor_challenge_invalid"
	| "second_factor_locked"
	| "login_rate_limited"
	| "rate_limit_unavailable"
	| "two_factor_already_enabled"
	| "two_factor_not_enabled"
	| "two_factor_enrollment_missing"
	| "two_factor_setup_required"
	| "sign_up_closed"
	| "sign_up_not_found"
	| "sign_up_expired"
	| "sign_up_used";

export type DomainErrorValue = string | number | boolean | null;

export class DomainError extends Error {
	constructor(
		readonly code: DomainErrorCode,
		readonly rows: ImportRowError[] = [],
		readonly values: Readonly<Record<string, DomainErrorValue>> = {},
	) {
		super(code);
	}
}
