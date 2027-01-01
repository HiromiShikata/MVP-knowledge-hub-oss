import type { ContractState, ExportedTablePolicy } from "../../policy/tenantDataPolicy";

export type { ContractState } from "../../policy/tenantDataPolicy";

export type TenantExportRecord = Readonly<Record<string, unknown>>;
export type TenantTablePage = { rowid: number; record: TenantExportRecord }[];
export type DeletionCounts = Readonly<Record<string, number>>;
export type TenantDeletionRecord = { tenantId: string; deletedAt: string; counts: DeletionCounts };

export interface TenantDataRepository {
	readExportPage(tenantId: string, policy: ExportedTablePolicy, afterRowid: number, limit: number): Promise<TenantTablePage>;
	listContractStates(): Promise<ContractState[]>;
	deleteTenantData(tenantId: string, deletedAt: string): Promise<DeletionCounts | null>;
	listUndeliveredDeletions(): Promise<TenantDeletionRecord[]>;
	markDeletionDelivered(tenantId: string, deliveredAt: string): Promise<void>;
}
