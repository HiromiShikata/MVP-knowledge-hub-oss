import { type PermissionCode, permissionCodes } from "../entity/Permission";
import { DomainError } from "./DomainError";

export type Input = Record<string, unknown>;

const maximumTextLength = 200;

export const requireText = (value: unknown) => {
	if (typeof value !== "string" || value.trim() === "" || value.trim().length > maximumTextLength) throw new DomainError("invalid_input");
	return value.trim();
};

export const isEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && value.length <= maximumTextLength;

export const requireEmail = (value: unknown) => {
	const email = requireText(value).toLowerCase();
	if (!isEmail(email)) throw new DomainError("invalid_input");
	return email;
};

export const optionalEmail = (value: unknown) => (value === null || value === undefined || value === "" ? null : requireEmail(value));

export const optionalHttpUrl = (value: unknown) => {
	if (value === null || value === undefined || value === "") return null;
	const text = requireText(value);
	if (!/^https?:\/\//i.test(text) || !URL.canParse(text)) throw new DomainError("invalid_input");
	return text;
};

export const requireIdList = (value: unknown): string[] => {
	if (value === undefined) return [];
	if (!Array.isArray(value) || !value.every((item) => typeof item === "string")) throw new DomainError("invalid_input");
	return [...new Set(value as string[])];
};

export const requirePermissionList = (value: unknown): PermissionCode[] =>
	requireIdList(value).map((code) => {
		const permission = permissionCodes.find((candidate) => candidate === code);
		if (!permission) throw new DomainError("invalid_input");
		return permission;
	});
