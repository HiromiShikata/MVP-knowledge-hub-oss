import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { createRecordingSendEmail } from "../../mail/sendEmail.testSupport";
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
});
