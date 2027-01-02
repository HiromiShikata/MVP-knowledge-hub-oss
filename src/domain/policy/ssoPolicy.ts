import type { IdTokenClaims } from "../usecase/adapter-interface/OpenIdProvider";
import { DomainError } from "../usecase/DomainError";

const internalHostnamePattern = /(^localhost$)|(\.localhost$)|(\.local$)|(\.internal$)|(\.lan$)|(\.home\.arpa$)/;
const ipv4LiteralPattern = /^\d{1,3}(\.\d{1,3}){3}$/;
const emailDomainPattern = /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

const isInternalIpv4 = (host: string) => {
	const [first, second] = host.split(".").map(Number);
	return (
		first === 0 ||
		first === 10 ||
		first === 127 ||
		(first === 100 && second >= 64 && second <= 127) ||
		(first === 169 && second === 254) ||
		(first === 172 && second >= 16 && second <= 31) ||
		(first === 192 && second === 168) ||
		first >= 224
	);
};

const isInternalIpv6 = (address: string) =>
	address === "::" || address === "::1" || address.startsWith("::ffff:") || /^f[cd]/.test(address) || /^fe[89ab]/.test(address);

const isInternalHost = (host: string) => {
	if (internalHostnamePattern.test(host)) return true;
	if (ipv4LiteralPattern.test(host)) return isInternalIpv4(host);
	if (host.startsWith("[")) return isInternalIpv6(host.slice(1, -1));
	return !host.includes(".");
};

export const isAllowedIdentityProviderUrl = (value: string) => {
	if (!URL.canParse(value)) return false;
	const url = new URL(value);
	return url.protocol === "https:" && url.username === "" && url.password === "" && !isInternalHost(url.hostname.toLowerCase());
};

export const isValidIssuerUrl = (value: string) => {
	if (!isAllowedIdentityProviderUrl(value)) return false;
	const url = new URL(value);
	return url.search === "" && url.hash === "";
};

export const emailDomainOf = (email: string) => email.slice(email.lastIndexOf("@") + 1).toLowerCase();

export const isValidEmailDomain = (domain: string) => emailDomainPattern.test(domain);

const base64UrlOf = (bytes: Uint8Array) =>
	btoa(String.fromCharCode(...bytes))
		.replaceAll("+", "-")
		.replaceAll("/", "_")
		.replace(/=+$/, "");

export const codeChallengeOf = async (codeVerifier: string) =>
	base64UrlOf(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(codeVerifier))));

export const requireVerifiedEmail = (claims: { email?: IdTokenClaims["email"]; emailVerified?: IdTokenClaims["emailVerified"] }) => {
	if (claims.emailVerified !== true) throw new DomainError("sso_email_unverified");
	if (typeof claims.email !== "string" || claims.email.trim() === "") throw new DomainError("sso_user_not_allowed");
	return claims.email.trim().toLowerCase();
};
