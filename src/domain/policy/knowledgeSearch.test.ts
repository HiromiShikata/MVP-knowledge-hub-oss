import { describe, expect, it } from "vitest";
import { buildSearchTerms, escapeLikePattern, evidenceCoverage } from "./knowledgeSearch";

describe("buildSearchTerms", () => {
	it("turns words of three characters or more into quoted trigrams", () => {
		const terms = buildSearchTerms("返品期限");
		expect(terms.matchQuery).toBe('"返品期" OR "品期限"');
		expect(terms.likeTerms).toEqual([]);
		expect(terms.coverageTerms).toEqual(["返品期", "品期限"]);
	});

	it("sends words shorter than three characters to LIKE instead of MATCH", () => {
		const terms = buildSearchTerms("AI 返品期限");
		expect(terms.likeTerms).toEqual(["ai"]);
		expect(terms.matchQuery).toBe('"返品期" OR "品期限"');
		expect(terms.coverageTerms).toEqual(["返品期", "品期限", "ai"]);
	});

	it("gives no MATCH query when every word is short", () => {
		const terms = buildSearchTerms("AI と PC");
		expect(terms.matchQuery).toBeNull();
		expect(terms.likeTerms.sort()).toEqual(["ai", "pc", "と"].sort());
	});

	it("never passes FTS5 syntax into MATCH, even in a question that is full of it", () => {
		const terms = buildSearchTerms("\"AND\" OR NOT NEAR(*) col:^ {x} -y + ( ) 'quote' ＡＮＤ");
		expect(terms.matchQuery).not.toMatch(/[*:^{}()+-]/);
		for (const trigram of terms.matchQuery?.split(" OR ") ?? []) expect(trigram).toMatch(/^"[^"]{3}"$/);
	});

	it("normalizes full-width letters and case before splitting", () => {
		const terms = buildSearchTerms("ＡＩＴＯＯＬ");
		expect(terms.matchQuery).toBe('"ait" OR "ito" OR "too" OR "ool"');
	});

	it("returns no terms for a question without letters or digits", () => {
		const terms = buildSearchTerms("？？！！ ... 、。");
		expect(terms.matchQuery).toBeNull();
		expect(terms.coverageTerms).toEqual([]);
		expect(evidenceCoverage(terms, "title", "body")).toBe(0);
	});
});

describe("evidenceCoverage", () => {
	it("is the share of the question's terms that the document contains", () => {
		const terms = buildSearchTerms("返品期限");
		expect(evidenceCoverage(terms, "返品", "返品期限は30日です")).toBe(1);
		expect(evidenceCoverage(terms, "返品", "返品期間の案内")).toBe(0.5);
		expect(evidenceCoverage(terms, "勤怠", "申請の手順")).toBe(0);
	});
});

describe("escapeLikePattern", () => {
	it("escapes LIKE wildcards and the escape character", () => {
		expect(escapeLikePattern("a%b_c\\d")).toBe("%a\\%b\\_c\\\\d%");
	});
});
