import { describe, expect, it } from "vitest";
import { recordAuditLog } from "./accessControl";
import type { AuditLogRepository } from "./adapter-interface/AuditLogRepository";
import type { Clock } from "./adapter-interface/Clock";

type AuditLogEntry = Parameters<typeof recordAuditLog>[1];

const fixedClock: Clock = { now: () => new Date("2026-12-28T12:34:56.000Z") };

describe("recordAuditLog", () => {
	it("stores the entry with the id and the creation time read from the clock", async () => {
		const inserted: unknown[] = [];
		const auditLogs = { insert: async (log: unknown) => void inserted.push(log) } as unknown as AuditLogRepository;
		const entry: AuditLogEntry = {
			tenantId: "tenant-1",
			actorUserId: "user-1",
			action: "role.created",
			targetType: "role",
			targetId: "role-1",
			targetLabel: "Owner",
		};

		await recordAuditLog(auditLogs, entry, fixedClock);

		expect(inserted).toEqual([expect.objectContaining({ ...entry, createdAt: "2026-12-28T12:34:56.000Z", id: expect.any(String) })]);
	});
});
