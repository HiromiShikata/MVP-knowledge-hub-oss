import { checkFetchableUrl } from "../../domain/policy/webPageUrlPolicy";
import type { FetchedPage, WebPageFetcher } from "../../domain/usecase/adapter-interface/WebPageFetcher";
import { DomainError } from "../../domain/usecase/DomainError";

export const maximumRedirects = 3;
export const maximumResponseBytes = 1_000_000;
export const fetchTimeoutMilliseconds = 10_000;

const skippedElements = "script, style, nav, noscript, template, svg, iframe";
const blockElements = "p, div, br, li, tr, h1, h2, h3, h4, h5, h6, section, article, header, footer, table, ul, ol";

const fetchFailed = (reason: string) => new DomainError("knowledge_fetch_failed", [], { reason });

const readLimited = async (response: Response): Promise<ArrayBuffer> => {
	const declared = Number(response.headers.get("content-length") ?? "0");
	if (declared > maximumResponseBytes) throw fetchFailed("too_large");
	if (!response.body) return new ArrayBuffer(0);
	const reader = response.body.getReader();
	const chunks: Uint8Array[] = [];
	let total = 0;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		total += value.byteLength;
		if (total > maximumResponseBytes) {
			await reader.cancel();
			throw fetchFailed("too_large");
		}
		chunks.push(value);
	}
	const bytes = new Uint8Array(total);
	let offset = 0;
	for (const chunk of chunks) {
		bytes.set(chunk, offset);
		offset += chunk.byteLength;
	}
	return bytes.buffer as ArrayBuffer;
};

// The page is decoded to text before the rewriter sees it, so the rewriter never has to guess the source encoding.
const decodeBody = (bytes: ArrayBuffer, contentType: string): string => {
	const head = new Uint8Array(bytes.slice(0, 2048));
	const latin = String.fromCharCode(...head);
	const label =
		/charset\s*=\s*["']?\s*([A-Za-z0-9_-]+)/i.exec(contentType)?.[1] ?? /<meta[^>]+charset\s*=\s*["']?\s*([A-Za-z0-9_-]+)/i.exec(latin)?.[1] ?? "utf-8";
	try {
		return new TextDecoder(label).decode(bytes);
	} catch {
		return new TextDecoder("utf-8").decode(bytes);
	}
};

export const extractHtmlText = async (html: string): Promise<FetchedPage> => {
	const page = { title: "", body: "" };
	let skipDepth = 0;
	const rewritten = new HTMLRewriter()
		.on(skippedElements, {
			element(element) {
				skipDepth++;
				element.onEndTag(() => {
					skipDepth--;
				});
			},
		})
		.on(blockElements, {
			element() {
				if (skipDepth === 0) page.body += "\n";
			},
		})
		.on("title", {
			text(chunk) {
				page.title += chunk.text;
			},
		})
		.on("body", {
			text(chunk) {
				if (skipDepth === 0) page.body += chunk.text;
			},
		})
		.transform(new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } }));
	await rewritten.text();
	return { title: page.title.trim(), body: page.body };
};

const isHtml = (contentType: string) => /^text\/html\b/i.test(contentType);
const isPlainText = (contentType: string) => /^text\/plain\b/i.test(contentType);

export class CloudflareWebPageFetcher implements WebPageFetcher {
	constructor(private readonly request: typeof fetch = fetch) {}

	async fetch(url: string): Promise<FetchedPage> {
		let target = url;
		for (let hop = 0; hop <= maximumRedirects; hop++) {
			const checked = checkFetchableUrl(target);
			if (!checked.ok) throw new DomainError("knowledge_url_rejected", [], { reason: checked.reason });
			const response = await this.get(checked.url);
			if (response.status >= 300 && response.status < 400) {
				const location = response.headers.get("location");
				await response.body?.cancel();
				if (!location) throw fetchFailed("redirect_without_location");
				target = new URL(location, checked.url).href;
				continue;
			}
			if (!response.ok) {
				await response.body?.cancel();
				throw new DomainError("knowledge_fetch_failed", [], { reason: "status", status: response.status });
			}
			const contentType = response.headers.get("content-type") ?? "";
			if (!isHtml(contentType) && !isPlainText(contentType)) {
				await response.body?.cancel();
				throw fetchFailed("content_type");
			}
			const bytes = await this.readBody(response);
			const text = decodeBody(bytes, contentType);
			if (isPlainText(contentType)) return { title: checked.url.pathname, body: text };
			return extractHtmlText(text);
		}
		throw fetchFailed("too_many_redirects");
	}

	private async get(url: URL) {
		try {
			return await this.request(url.href, {
				redirect: "manual",
				signal: AbortSignal.timeout(fetchTimeoutMilliseconds),
				headers: { accept: "text/html, text/plain;q=0.9" },
			});
		} catch (error) {
			console.error("knowledge page request failed", error);
			throw fetchFailed("network");
		}
	}

	private async readBody(response: Response) {
		try {
			return await readLimited(response);
		} catch (error) {
			if (error instanceof DomainError) throw error;
			console.error("knowledge page body read failed", error);
			throw fetchFailed("timeout_or_network");
		}
	}
}
