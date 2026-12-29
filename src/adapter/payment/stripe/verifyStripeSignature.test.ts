import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { verifyStripeSignature } from "./verifyStripeSignature";

const secret = "whsec_unit_test_secret";
const payload = '{"id":"evt_1","type":"invoice.paid"}';
const nowSeconds = 1_800_000_000;

const sign = (timestamp: number, body: string, key: string) => createHmac("sha256", key).update(`${timestamp}.${body}`).digest("hex");

describe("verifyStripeSignature", () => {
	it.each([
		{
			name: "accepts a signature computed over the raw body at the current time",
			header: (t: number) => `t=${t},v1=${sign(t, payload, secret)}`,
			body: payload,
			now: nowSeconds,
			expected: true,
		},
		{
			name: "accepts when any of several v1 signatures matches",
			header: (t: number) => `t=${t},v1=${"0".repeat(64)},v1=${sign(t, payload, secret)},v0=abc`,
			body: payload,
			now: nowSeconds,
			expected: true,
		},
		{
			name: "accepts a timestamp exactly 300 seconds old",
			header: (t: number) => `t=${t},v1=${sign(t, payload, secret)}`,
			body: payload,
			now: nowSeconds + 300,
			expected: true,
		},
		{
			name: "rejects a timestamp 301 seconds old",
			header: (t: number) => `t=${t},v1=${sign(t, payload, secret)}`,
			body: payload,
			now: nowSeconds + 301,
			expected: false,
		},
		{
			name: "rejects a timestamp 301 seconds in the future",
			header: (t: number) => `t=${t},v1=${sign(t, payload, secret)}`,
			body: payload,
			now: nowSeconds - 301,
			expected: false,
		},
		{
			name: "rejects a body that differs from the signed one",
			header: (t: number) => `t=${t},v1=${sign(t, payload, secret)}`,
			body: '{"id":"evt_2","type":"invoice.paid"}',
			now: nowSeconds,
			expected: false,
		},
		{
			name: "rejects a signature made with another secret",
			header: (t: number) => `t=${t},v1=${sign(t, payload, "whsec_other")}`,
			body: payload,
			now: nowSeconds,
			expected: false,
		},
		{
			name: "rejects a header without a v1 signature",
			header: (t: number) => `t=${t},v0=${sign(t, payload, secret)}`,
			body: payload,
			now: nowSeconds,
			expected: false,
		},
		{
			name: "rejects a header without a timestamp",
			header: (t: number) => `v1=${sign(t, payload, secret)}`,
			body: payload,
			now: nowSeconds,
			expected: false,
		},
		{
			name: "rejects an empty header",
			header: () => "",
			body: payload,
			now: nowSeconds,
			expected: false,
		},
		{
			name: "rejects a non-numeric timestamp",
			header: (t: number) => `t=${t}x,v1=${sign(t, payload, secret)}`,
			body: payload,
			now: nowSeconds,
			expected: false,
		},
	])("$name", async ({ header, body, now, expected }) => {
		expect(await verifyStripeSignature({ payload: body, header: header(nowSeconds), secret, nowSeconds: now })).toBe(expected);
	});
});
