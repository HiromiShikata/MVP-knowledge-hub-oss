import type { AuditLog } from "../../entity/AuditLog";
import type { Role } from "../../entity/Role";
import type { SignUpRequest } from "../../entity/SignUpRequest";
import type { Tenant } from "../../entity/Tenant";
import type { User } from "../../entity/User";
import type { AuditLogRepository } from "./AuditLogRepository";

export type SignUpCompletion = {
	requestId: string;
	usedAt: string;
	tenant: Tenant;
	ownerRole: Role;
	owner: User;
	auditLog: AuditLog;
};

export interface SignUpRequestRepository {
	findByTokenHash(tokenHash: string): Promise<SignUpRequest | null>;
	insert(request: SignUpRequest): Promise<void>;
	delete(id: string): Promise<void>;
	deleteExpiredUnconfirmed(now: string): Promise<void>;
	complete(completion: SignUpCompletion): Promise<boolean>;
}

export interface SignUpSettingRepository {
	isOpen(): Promise<boolean>;
	setOpen(isOpen: boolean, updatedAt: string): Promise<void>;
}

export interface SignUpAttemptRepository {
	countSince(keyHash: string, since: string): Promise<number>;
	insert(attempt: { id: string; keyHash: string; createdAt: string }): Promise<void>;
	deleteCreatedBefore(createdBefore: string): Promise<void>;
}

export type SignUpRepositories = {
	users: { findByEmail(email: string): Promise<User | null> };
	signUps: SignUpRequestRepository;
	settings: SignUpSettingRepository;
	attempts: SignUpAttemptRepository;
	auditLogs: AuditLogRepository;
};
