import { isDeletionDue } from "../policy/tenantDataPolicy";
import type { Clock } from "./adapter-interface/Clock";
import type { MailMessage, MailSender } from "./adapter-interface/MailSender";
import type { TenantDataRepository, TenantDeletionRecord } from "./adapter-interface/TenantDataRepository";

export type TenantDataDeletionSettings = { recipient: string; sender: string };
export type TenantDataDeletionLogger = { error: (message: string) => void };

const deletionMail = (settings: TenantDataDeletionSettings, record: TenantDeletionRecord): MailMessage => {
	const counts = Object.entries(record.counts).map(([table, count]) => `${table}: ${count}`);
	const text = [
		`契約の終了から 90 日を過ぎたため、次のテナントの全データを削除しました。`,
		`テナント: ${record.tenantId}`,
		`削除した日時（UTC）: ${record.deletedAt}`,
		"表ごとの削除件数:",
		...counts.map((line) => `- ${line}`),
	].join("\n");
	return {
		to: settings.recipient,
		from: settings.sender,
		subject: `[MVP-knowledge-hub] 契約終了後 90 日のテナントデータを削除 (${record.tenantId})`,
		text,
		html: `<pre>${text.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`)}</pre>`,
	};
};

export class TenantDataDeletionUseCase {
	constructor(
		private readonly repository: TenantDataRepository,
		private readonly clock: Clock,
		private readonly mailSender: MailSender | null,
		private readonly settings: TenantDataDeletionSettings | null,
		private readonly logger: TenantDataDeletionLogger = console,
	) {}

	async deleteExpiredTenants(): Promise<void> {
		if (!this.settings || !this.mailSender) {
			this.logger.error("tenant data deletion is not configured (sender or operator address); no tenant data was deleted");
			return;
		}
		const now = this.clock.now();
		const failures: { target: string; error: unknown }[] = [];
		for (const state of await this.repository.listContractStates()) {
			if (!isDeletionDue(state, now)) continue;
			try {
				await this.repository.deleteTenantData(state.tenantId, now.toISOString());
			} catch (error) {
				failures.push({ target: `delete ${state.tenantId}`, error });
			}
		}
		const mailSender = this.mailSender;
		const settings = this.settings;
		for (const record of await this.repository.listUndeliveredDeletions()) {
			try {
				await mailSender.send(deletionMail(settings, record));
				await this.repository.markDeletionDelivered(record.tenantId, this.clock.now().toISOString());
			} catch (error) {
				failures.push({ target: `notify ${record.tenantId}`, error });
			}
		}
		if (failures.length > 0) {
			throw new AggregateError(
				failures.map((failure) => failure.error),
				`tenant data deletion failed: ${failures.map((failure) => failure.target).join(", ")}`,
			);
		}
	}
}
