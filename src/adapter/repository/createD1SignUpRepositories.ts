import type { SignUpRepositories } from "../../domain/usecase/adapter-interface/SignUpRepositories";
import { D1AuditLogRepository } from "./D1AuditLogRepository";
import { D1SignUpAttemptRepository } from "./D1SignUpAttemptRepository";
import { D1SignUpRequestRepository } from "./D1SignUpRequestRepository";
import { D1SignUpSettingRepository } from "./D1SignUpSettingRepository";
import { D1UserRepository } from "./D1UserRepository";

export const createD1SignUpRepositories = (database: D1Database): SignUpRepositories => ({
	users: new D1UserRepository(database),
	signUps: new D1SignUpRequestRepository(database),
	settings: new D1SignUpSettingRepository(database),
	attempts: new D1SignUpAttemptRepository(database),
	auditLogs: new D1AuditLogRepository(database),
});
