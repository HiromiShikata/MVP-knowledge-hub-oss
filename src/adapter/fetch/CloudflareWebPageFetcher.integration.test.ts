import { afterEach, describe, expect, it, vi } from "vitest";
import { DomainError } from "../../domain/usecase/DomainError";
import { CloudflareWebPageFetcher, maximumRedirects, maximumResponseBytes } from "./CloudflareWebPageFetcher";

type Reply = Response | ((url: string) => Response);

const serving = (replies: Record<string, Reply>) => {
	const requested: string[] = [];
	const request = (async (input: string | URL | Request) => {
		const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
		requested.push(url);
		const reply = replies[url];
		if (!reply) return new Response("missing", { status: 404 });
		return typeof reply === "function" ? reply(url) : reply.clone();
	}) as typeof fetch;
	return { request, requested };
};

const html = (body: string) => new Response(body, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } });

const errorOf = async (action: () => Promise<unknown>) => {
	try {
		await action();
	} catch (error) {
		if (error instanceof DomainError) return { code: error.code, values: error.values };
		throw error;
	}
	throw new Error("expected a DomainError");
};

describe("CloudflareWebPageFetcher", () => {
	it("extracts the title and the visible text, and drops script, style, and navigation text", async () => {
		const { request } = serving({
			"https://example.com/kb/returns": html(
				"<html><head><title>返品ルール</title><style>.x{}</style></head><body><nav>メニュー</nav><script>var secret = 1;</script><p>返品の期限は30日以内です。</p><div>送料は別途</div></body></html>",
			),
		});
		const page = await new CloudflareWebPageFetcher(request).fetch("https://example.com/kb/returns");
		expect(page.title).toBe("返品ルール");
		expect(page.body).toContain("返品の期限は30日以内です。");
		expect(page.body).toContain("送料は別途");
		expect(page.body).not.toContain("secret");
		expect(page.body).not.toContain("メニュー");
		expect(page.body).not.toContain(".x{}");
	});

	it("accepts plain text pages", async () => {
		const { request } = serving({
			"https://example.com/kb/memo.txt": new Response("1行目\n2行目", { status: 200, headers: { "content-type": "text/plain" } }),
		});
		expect(await new CloudflareWebPageFetcher(request).fetch("https://example.com/kb/memo.txt")).toEqual({
			title: "/kb/memo.txt",
			body: "1行目\n2行目",
		});
	});

	it("refuses a redirect into an internal address without requesting it", async () => {
		const { request, requested } = serving({
			"https://example.com/start": new Response(null, { status: 302, headers: { location: "http://127.0.0.1/admin" } }),
		});
		expect(await errorOf(() => new CloudflareWebPageFetcher(request).fetch("https://example.com/start"))).toEqual({
			code: "knowledge_url_rejected",
			values: { reason: "address" },
		});
		expect(requested).toEqual(["https://example.com/start"]);
	});

	it("follows a permitted redirect, resolving a relative location against the current page", async () => {
		const { request, requested } = serving({
			"https://example.com/old": new Response(null, { status: 301, headers: { location: "/new/page" } }),
			"https://example.com/new/page": html("<title>新</title><body>本文</body>"),
		});
		expect(await new CloudflareWebPageFetcher(request).fetch("https://example.com/old")).toMatchObject({
			title: "新",
			body: expect.stringContaining("本文"),
		});
		expect(requested).toEqual(["https://example.com/old", "https://example.com/new/page"]);
	});

	it("stops after the redirect limit", async () => {
		const loop = (url: string) => new Response(null, { status: 302, headers: { location: `${url}x` } });
		const replies: Record<string, Reply> = {};
		let url = "https://example.com/r";
		for (let hop = 0; hop <= maximumRedirects + 1; hop++) {
			replies[url] = loop(url);
			url = `${url}x`;
		}
		expect(await errorOf(() => new CloudflareWebPageFetcher(serving(replies).request).fetch("https://example.com/r"))).toEqual({
			code: "knowledge_fetch_failed",
			values: { reason: "too_many_redirects" },
		});
	});

	it("refuses other content types, error statuses, and bodies over the size limit", async () => {
		const { request } = serving({
			"https://example.com/image": new Response("binary", { status: 200, headers: { "content-type": "image/png" } }),
			"https://example.com/error": new Response("oops", { status: 500, headers: { "content-type": "text/html" } }),
			"https://example.com/declared": new Response("small", {
				status: 200,
				headers: { "content-type": "text/html", "content-length": String(maximumResponseBytes + 1) },
			}),
			"https://example.com/streamed": html(`<body>${"a".repeat(maximumResponseBytes + 10)}</body>`),
		});
		const fetcher = new CloudflareWebPageFetcher(request);
		expect(await errorOf(() => fetcher.fetch("https://example.com/image"))).toEqual({
			code: "knowledge_fetch_failed",
			values: { reason: "content_type" },
		});
		expect(await errorOf(() => fetcher.fetch("https://example.com/error"))).toEqual({
			code: "knowledge_fetch_failed",
			values: { reason: "status", status: 500 },
		});
		expect(await errorOf(() => fetcher.fetch("https://example.com/declared"))).toEqual({
			code: "knowledge_fetch_failed",
			values: { reason: "too_large" },
		});
		expect(await errorOf(() => fetcher.fetch("https://example.com/streamed"))).toEqual({
			code: "knowledge_fetch_failed",
			values: { reason: "too_large" },
		});
	});

	it("decodes the page with the charset of its header, then with the charset declared in its meta tag", async () => {
		const latin1 = (text: string) => Uint8Array.from(text, (character) => character.charCodeAt(0)).buffer;
		const { request } = serving({
			"https://example.com/kb/header": new Response(latin1("<title>café</title><body>café</body>"), {
				status: 200,
				headers: { "content-type": "text/html; charset=iso-8859-1" },
			}),
			"https://example.com/kb/meta": new Response(latin1('<meta charset="iso-8859-1"><title>café</title><body>café</body>'), {
				status: 200,
				headers: { "content-type": "text/html" },
			}),
		});
		const fetcher = new CloudflareWebPageFetcher(request);
		expect(await fetcher.fetch("https://example.com/kb/header")).toMatchObject({ title: "café", body: expect.stringContaining("café") });
		expect(await fetcher.fetch("https://example.com/kb/meta")).toMatchObject({ title: "café", body: expect.stringContaining("café") });
	});

	it("decodes Shift_JIS and EUC-JP pages into the Japanese text they contain", async () => {
		const hexBytes = (hex: string) => Uint8Array.from(hex.match(/../g) ?? [], (pair) => Number.parseInt(pair, 16));
		const ascii = (text: string) => Uint8Array.from(text, (character) => character.charCodeAt(0));
		const joined = (...parts: Uint8Array[]) => {
			const out = new Uint8Array(parts.reduce((total, part) => total + part.byteLength, 0));
			let offset = 0;
			for (const part of parts) {
				out.set(part, offset);
				offset += part.byteLength;
			}
			return out.buffer;
		};
		const shiftJisTitle = "95d49569838b815b838b";
		const shiftJisBody = "95d4956982cc8afa8cc082cd333093fa88c893e082c582b78142";
		const eucJpTitle = "cad6c9caa5eba1bca5eb";
		const eucJpBody = "cad6c9caa4ceb4fcb8c2a4cf3330c6fcb0cac6e2a4c7a4b9a1a3";
		const { request } = serving({
			"https://example.com/kb/sjis-header": new Response(
				joined(ascii("<title>"), hexBytes(shiftJisTitle), ascii("</title><body>"), hexBytes(shiftJisBody), ascii("</body>")),
				{ status: 200, headers: { "content-type": "text/html; charset=Shift_JIS" } },
			),
			"https://example.com/kb/eucjp-meta": new Response(
				joined(
					ascii('<meta http-equiv="Content-Type" content="text/html; charset=EUC-JP"><title>'),
					hexBytes(eucJpTitle),
					ascii("</title><body>"),
					hexBytes(eucJpBody),
					ascii("</body>"),
				),
				{ status: 200, headers: { "content-type": "text/html" } },
			),
		});
		const fetcher = new CloudflareWebPageFetcher(request);
		const expected = { title: "返品ルール", body: expect.stringContaining("返品の期限は30日以内です。") };
		expect(await fetcher.fetch("https://example.com/kb/sjis-header")).toMatchObject(expected);
		expect(await fetcher.fetch("https://example.com/kb/eucjp-meta")).toMatchObject(expected);
	});

	it("reports a body that fails while it is read as a fetch failure", async () => {
		const broken = new ReadableStream<Uint8Array>({
			start(controller) {
				controller.enqueue(new TextEncoder().encode("<body>途中"));
				controller.error(new Error("reset by peer"));
			},
		});
		const { request } = serving({
			"https://example.com/kb/broken": new Response(broken, { status: 200, headers: { "content-type": "text/html" } }),
		});
		expect(await errorOf(() => new CloudflareWebPageFetcher(request).fetch("https://example.com/kb/broken"))).toEqual({
			code: "knowledge_fetch_failed",
			values: { reason: "timeout_or_network" },
		});
	});

	it("reports a network failure as a fetch failure", async () => {
		const request = (async () => {
			throw new TypeError("connection reset");
		}) as typeof fetch;
		expect(await errorOf(() => new CloudflareWebPageFetcher(request).fetch("https://example.com/down"))).toEqual({
			code: "knowledge_fetch_failed",
			values: { reason: "network" },
		});
	});
});

describe("CloudflareWebPageFetcher default wiring", () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it("reaches the global fetch when constructed without a request function", async () => {
		const calls: string[] = [];
		vi.stubGlobal("fetch", function (this: unknown, input: string | URL | Request) {
			if (this !== undefined && this !== globalThis) throw new TypeError("Illegal invocation");
			calls.push(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
			return Promise.resolve(html("<html><head><title>既定</title></head><body><p>既定の経路で取得します。</p></body></html>"));
		});
		const page = await new CloudflareWebPageFetcher().fetch("https://example.com/kb/default");
		expect(calls).toEqual(["https://example.com/kb/default"]);
		expect(page.title).toBe("既定");
		expect(page.body).toContain("既定の経路で取得します。");
	});
});
