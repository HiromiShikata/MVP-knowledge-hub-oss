import { describe, expect, it } from "vitest";
import { parseCsv } from "./parseCsv";

describe("parseCsv", () => {
	it.each([
		{ input: "\uFEFF組織名,上位組織名\r\n営業部,\r\n", rows: [{ line: 2, cells: ["営業部", ""] }], isMalformed: false },
		{ input: 'a,b\n"x,y","say ""hi"""', rows: [{ line: 2, cells: ["x,y", 'say "hi"'] }], isMalformed: false },
		{
			input: 'a,b\n"two\nlines",c\nd,e',
			rows: [
				{ line: 2, cells: ["two\nlines", "c"] },
				{ line: 4, cells: ["d", "e"] },
			],
			isMalformed: false,
		},
		{ input: 'a,b\n"open,c', rows: [{ line: 2, cells: ["open,c"] }], isMalformed: true },
	])("parses $input", ({ input, rows, isMalformed }) => {
		const document = parseCsv(input);
		expect(document.rows).toEqual(rows);
		expect(document.isMalformed).toBe(isMalformed);
	});
});
