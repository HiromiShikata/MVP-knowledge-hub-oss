import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { createRecordingSendEmail } from "../../mail/sendEmail.testSupport";
import { D1SignUpAttemptRepository } from "../../repository/D1SignUpAttemptRepository";
import { D1SignUpRequestRepository } from "../../repository/D1SignUpRequestRepository";
import { seedTenant } from "../../repository/tenantDataSeed.testSupport";
import { handleScheduled } from "./index";

const contractEndEnabled = env.CONTRACT_END_ENABLED === "true";
const deletionEnabled = contractEndEnabled && env.PAID_ACCESS_GATE === "enabled";
const daysAgo = (days: number) => new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
const tenantExists = async (tenantId: string) =>
	(await env.DB.prepare("SELECT COUNT(*) AS count FROM tenants WHERE id = ?").bind(tenantId).first<{ count: number }>())?.count === 1;

describe("the daily tenant data deletion job", () => {
	it.skipIf(!deletionEnabled)("deletes the tenant 91 days after its contract ended, keeps the tenant at 89 days, and mails the operator", async () => {
		await seedTenant(env.DB, "tenant-job-91", { status: "ended", endedAt: daysAgo(91) });
		await seedTenant(env.DB, "tenant-job-89", { status: "ended", endedAt: daysAgo(89) });
		const recording = createRecordingSendEmail();

		await handleScheduled({
			DB: env.DB,
			EMAIL: recording.binding,
			MAIL_SENDER_ADDRESS: "sender@example.test",
			OPERATOR_EMAIL_ADDRESS: "ops@example.test",
			CONTRACT_END_ENABLED: env.CONTRACT_END_ENABLED,
			PAID_ACCESS_GATE: env.PAID_ACCESS_GATE,
		});

		expect(await tenantExists("tenant-job-91")).toBe(false);
		expect(await tenantExists("tenant-job-89")).toBe(true);
		const notices = recording.messages.filter((message) => message.text.includes("tenant-job-91"));
		expect(notices).toHaveLength(1);
		expect(notices[0].to).toBe("ops@example.test");
		expect(notices[0].text).toContain("users: 2");
		const record = await env.DB.prepare("SELECT notified_at FROM tenant_data_deletions WHERE tenant_id = ?")
			.bind("tenant-job-91")
			.first<{ notified_at: string | null }>();
		expect(record?.notified_at).not.toBeNull();
	});

	it.skipIf(deletionEnabled)("keeps every tenant and sends no notice unless the flag and the payment gate are both on", async () => {
		await seedTenant(env.DB, "tenant-job-disabled", { status: "ended", endedAt: daysAgo(120) });
		const recording = createRecordingSendEmail();

		await handleScheduled({
			DB: env.DB,
			EMAIL: recording.binding,
			MAIL_SENDER_ADDRESS: "sender@example.test",
			OPERATOR_EMAIL_ADDRESS: "ops@example.test",
			CONTRACT_END_ENABLED: env.CONTRACT_END_ENABLED,
			PAID_ACCESS_GATE: env.PAID_ACCESS_GATE,
		});

		expect(await tenantExists("tenant-job-disabled")).toBe(true);
		expect(recording.messages.filter((message) => message.text.includes("tenant-job-disabled"))).toHaveLength(0);
	});

	it("deletes nothing when the operator address is not configured", async () => {
		await seedTenant(env.DB, "tenant-job-unconfigured", { status: "ended", endedAt: daysAgo(120) });

		await expect(
			handleScheduled({ DB: env.DB, CONTRACT_END_ENABLED: env.CONTRACT_END_ENABLED, PAID_ACCESS_GATE: env.PAID_ACCESS_GATE }),
		).resolves.toBeUndefined();

		expect(await tenantExists("tenant-job-unconfigured")).toBe(true);
	});

	it("deletes expired sign-up records during the daily scheduled jobs", async () => {
		const signUps = new D1SignUpRequestRepository(env.DB);
		const attempts = new D1SignUpAttemptRepository(env.DB);
		const createdAt = new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString();
		const request = {
			id: `scheduled-sign-up-${crypto.randomUUID()}`,
			companyName: "Scheduled test company",
			name: "Scheduled test owner",
			email: `scheduled-${crypto.randomUUID()}@example.test`,
			passwordHash: "password-hash",
			tokenHash: `scheduled-token-${crypto.randomUUID()}`,
			termsVersion: "2026-12-29",
			consentedAt: createdAt,
			expiresAt: createdAt,
			usedAt: null,
			tenantId: null,
			createdAt,
		};
		const attempt = { id: `scheduled-attempt-${crypto.randomUUID()}`, keyHash: "scheduled-key", createdAt };
		await signUps.insert(request);
		await attempts.insert(attempt);

		await handleScheduled({ DB: env.DB });

		expect(await env.DB.prepare("SELECT id FROM sign_up_requests WHERE id=?").bind(request.id).first()).toBeNull();
		expect(await env.DB.prepare("SELECT id FROM sign_up_attempts WHERE id=?").bind(attempt.id).first()).toBeNull();
	});
});
