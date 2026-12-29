const toleranceSeconds = 300;

const hexOf = (buffer: ArrayBuffer) => [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, "0")).join("");

const constantTimeEqual = (left: string, right: string) => {
	if (left.length !== right.length) return false;
	let difference = 0;
	for (let index = 0; index < left.length; index++) difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
	return difference === 0;
};

const parseHeader = (header: string) => {
	const parts = header.split(",").map((part) => part.split("=", 2) as [string, string | undefined]);
	const timestampText = parts.find(([key]) => key === "t")?.[1];
	const signatures = parts.filter(([key]) => key === "v1").map(([, value]) => value ?? "");
	if (timestampText === undefined || !/^\d+$/.test(timestampText)) return null;
	return { timestamp: Number(timestampText), signatures };
};

export const verifyStripeSignature = async ({
	payload,
	header,
	secret,
	nowSeconds,
}: {
	payload: string;
	header: string;
	secret: string;
	nowSeconds: number;
}): Promise<boolean> => {
	const parsed = parseHeader(header);
	if (!parsed || parsed.signatures.length === 0) return false;
	if (Math.abs(nowSeconds - parsed.timestamp) > toleranceSeconds) return false;
	const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
	const expected = hexOf(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${parsed.timestamp}.${payload}`)));
	return parsed.signatures.some((signature) => constantTimeEqual(signature, expected));
};
