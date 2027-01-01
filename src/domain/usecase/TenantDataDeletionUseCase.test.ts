import { describe, expect, it } from "vitest";
import type { ExportedTablePolicy } from "../policy/tenantDataPolicy";
import type { MailMessage, MailSender } from "./adapter-interface/MailSender";
import type { ContractState, DeletionCounts, TenantDataRepository, TenantDeletionRecord, TenantTablePage } from "./adapter-interface/TenantDataRepository";
import { TenantDataDeletionUseCase } from "./TenantDataDeletionUseCase";

const dayMilliseconds = 24 * 60 * 60 * 1000;
const now = new Date("2026-12-29T00:00:00.000Z");
const endedDaysAgo = (days: number) => new Date(now.getTime() - days * dayMilliseconds).toISOString();
const settings = { recipient: "operator@example.test", sender: "sender@example.test" };
const silentLogger = { error: () => {} };

class FakeTenantDataRepository implements TenantDataRepository {
	states: ContractState[] = [];
	deletedTenantIds: string[] = [];
	failDeletionsFor = new Set<string>();
	liveAfterListing = new Set<string>();
	undelivered = new Map<string, TenantDeletionRecord>();
	deliveredTenantIds: string[] = [];

	async readExportPage(_tenantId: string, _policy: ExportedTablePolicy, _afterRowid: number, _limit: number): Promise<TenantTablePage> {
		return [];
	}
	async listContractStates(): Promise<ContractState[]> {
		return this.states;
	}
	async deleteTenantData(tenantId: string, deletedAt: string): Promise<DeletionCounts | null> {
		if (this.liveAfterListing.has(tenantId)) return null;
		if (this.failDeletionsFor.has(tenantId)) {
			this.failDeletionsFor.delete(tenantId);
			throw new Error("E_D1_BATCH_FAILED");
		}
		this.deletedTenantIds.push(tenantId);
		this.states = this.states.filter((state) => state.tenantId !== tenantId);
		const counts = { users: 2, tenants: 1 };
		this.undelivered.set(tenantId, { tenantId, deletedAt, counts });
		return counts;
	}
	async listUndeliveredDeletions(): Promise<TenantDeletionRecord[]> {
		return [...this.undelivered.values()];
	}
	async markDeletionDelivered(tenantId: string): Promise<void> {
		this.deliveredTenantIds.push(tenantId);
		this.undelivered.delete(tenantId);
	}
}

class RecordingMailSender implements MailSender {
	sent: MailMessage[] = [];
	failNext = false;
	async send(message: MailMessage): Promise<void> {
		if (this.failNext) {
			this.failNext = false;
			throw new Error("E_DELIVERY_FAILED");
		}
		this.sent.push(message);
	}
}

const clock = { now: () => now };

describe("TenantDataDeletionUseCase", () => {
	it.each([
		{ days: 89, deleted: false },
		{ days: 90, deleted: false },
		{ days: 91, deleted: true },
	])("keeps or deletes a tenant whose contract ended $days days ago: deleted=$deleted", async ({ days, deleted }) => {
		const repository = new FakeTenantDataRepository();
		repository.states = [{ tenantId: "tenant-boundary", latestEndedAt: endedDaysAgo(days), hasLiveSubscription: false }];
		await new TenantDataDeletionUseCase(repository, clock, new RecordingMailSender(), settings, silentLogger).deleteExpiredTenants();
		expect(repository.deletedTenantIds).toEqual(deleted ? ["tenant-boundary"] : []);
	});

	it("never deletes a tenant that holds a live contract, even when an earlier contract ended long ago", async () => {
		const repository = new FakeTenantDataRepository();
		repository.states = [
			{ tenantId: "tenant-recontracted", latestEndedAt: endedDaysAgo(400), hasLiveSubscription: true },
			{ tenantId: "tenant-expired", latestEndedAt: endedDaysAgo(100), hasLiveSubscription: false },
		];
		await new TenantDataDeletionUseCase(repository, clock, new RecordingMailSender(), settings, silentLogger).deleteExpiredTenants();
		expect(repository.deletedTenantIds).toEqual(["tenant-expired"]);
	});

	it("continues with the other tenants when one deletion fails, and completes the failed one on the next run", async () => {
		const repository = new FakeTenantDataRepository();
		repository.states = [
			{ tenantId: "tenant-failing", latestEndedAt: endedDaysAgo(100), hasLiveSubscription: false },
			{ tenantId: "tenant-other", latestEndedAt: endedDaysAgo(100), hasLiveSubscription: false },
		];
		repository.failDeletionsFor.add("tenant-failing");
		const usecase = new TenantDataDeletionUseCase(repository, clock, new RecordingMailSender(), settings, silentLogger);

		await expect(usecase.deleteExpiredTenants()).rejects.toThrow(AggregateError);
		expect(repository.deletedTenantIds).toEqual(["tenant-other"]);

		await usecase.deleteExpiredTenants();
		expect(repository.deletedTenantIds).toEqual(["tenant-other", "tenant-failing"]);
	});

	it("does not delete or mail a tenant that got a live subscription after the list was read", async () => {
		const repository = new FakeTenantDataRepository();
		repository.states = [{ tenantId: "tenant-resubscribed", latestEndedAt: endedDaysAgo(100), hasLiveSubscription: false }];
		repository.liveAfterListing.add("tenant-resubscribed");
		const mail = new RecordingMailSender();
		await new TenantDataDeletionUseCase(repository, clock, mail, settings, silentLogger).deleteExpiredTenants();

		expect(repository.deletedTenantIds).toEqual([]);
		expect(mail.sent).toEqual([]);
	});

	it("mails the operator the tenant identifier, the time and the counts, and marks the notice delivered", async () => {
		const repository = new FakeTenantDataRepository();
		repository.states = [{ tenantId: "tenant-notified", latestEndedAt: endedDaysAgo(100), hasLiveSubscription: false }];
		const mail = new RecordingMailSender();
		await new TenantDataDeletionUseCase(repository, clock, mail, settings, silentLogger).deleteExpiredTenants();

		expect(mail.sent).toHaveLength(1);
		expect(mail.sent[0]).toMatchObject({ to: settings.recipient, from: settings.sender });
		expect(mail.sent[0].text).toContain("tenant-notified");
		expect(mail.sent[0].text).toContain("users: 2");
		expect(repository.deliveredTenantIds).toEqual(["tenant-notified"]);
	});

	it("keeps an undelivered notice and sends it on the next run when the mail fails", async () => {
		const repository = new FakeTenantDataRepository();
		repository.states = [{ tenantId: "tenant-mail", latestEndedAt: endedDaysAgo(100), hasLiveSubscription: false }];
		const mail = new RecordingMailSender();
		mail.failNext = true;
		const usecase = new TenantDataDeletionUseCase(repository, clock, mail, settings, silentLogger);

		await expect(usecase.deleteExpiredTenants()).rejects.toThrow(AggregateError);
		expect(repository.deliveredTenantIds).toEqual([]);

		await usecase.deleteExpiredTenants();
		expect(mail.sent).toHaveLength(1);
		expect(repository.deliveredTenantIds).toEqual(["tenant-mail"]);
	});

	it("deletes nothing when the operator address or the sender is not configured", async () => {
		const repository = new FakeTenantDataRepository();
		repository.states = [{ tenantId: "tenant-unconfigured", latestEndedAt: endedDaysAgo(100), hasLiveSubscription: false }];
		const errors: string[] = [];
		await new TenantDataDeletionUseCase(repository, clock, new RecordingMailSender(), null, {
			error: (message) => errors.push(message),
		}).deleteExpiredTenants();

		expect(repository.deletedTenantIds).toEqual([]);
		expect(errors).toHaveLength(1);
	});
});
