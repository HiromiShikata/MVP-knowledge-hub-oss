export type CsvRow = { line: number; cells: string[] };
export type CsvDocument = { headers: string[]; rows: CsvRow[]; isMalformed: boolean };

export const parseCsv = (input: string): CsvDocument => {
	const text = input.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
	const records: CsvRow[] = [];
	let cells: string[] = [];
	let cell = "";
	let quoted = false;
	let line = 1;
	let recordLine = 1;
	const endRecord = () => {
		cells.push(cell.trim());
		if (cells.some((value) => value !== "")) records.push({ line: recordLine, cells });
		cells = [];
		cell = "";
	};
	for (let index = 0; index < text.length; index++) {
		const character = text[index];
		if (character === "\n") line++;
		if (quoted) {
			if (character !== '"') cell += character;
			else if (text[index + 1] === '"') {
				cell += '"';
				index++;
			} else quoted = false;
		} else if (character === '"' && cell === "") quoted = true;
		else if (character === ",") {
			cells.push(cell.trim());
			cell = "";
		} else if (character === "\n") {
			endRecord();
			recordLine = line;
		} else cell += character;
	}
	endRecord();
	const [header, ...rows] = records;
	return { headers: header ? header.cells : [], rows, isMalformed: quoted };
};
