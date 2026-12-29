import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import type { TenantExportPart } from "../../domain/usecase/TenantDataExportUseCase";
import { tenantExportZipStream } from "./tenantExportZip";

const readZip = async (stream: ReadableStream<Uint8Array>) => {
	const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
	const files = unzipSync(bytes);
	return Object.fromEntries(Object.entries(files).map(([name, content]) => [name, strFromU8(content)]));
};

describe("tenantExportZipStream", () => {
	it("writes one entry per file with one JSON line per record, across several parts", async () => {
		const parts: TenantExportPart[] = [
			{ fileName: "roles.jsonl", records: [{ id: "role-1" }, { id: "role-2" }], endOfFile: false },
			{ fileName: "roles.jsonl", records: [{ id: "role-3" }], endOfFile: true },
			{ fileName: "manifest.jsonl", records: [{ tenantId: "tenant-example" }], endOfFile: true },
		];
		async function* source() {
			yield* parts;
		}

		const entries = await readZip(tenantExportZipStream(source()));

		expect(Object.keys(entries).sort()).toEqual(["manifest.jsonl", "roles.jsonl"]);
		expect(entries["roles.jsonl"]).toBe('{"id":"role-1"}\n{"id":"role-2"}\n{"id":"role-3"}\n');
		expect(entries["manifest.jsonl"]).toBe('{"tenantId":"tenant-example"}\n');
	});

	it("pulls each part only when the response body is read, so no table is held in memory at once", async () => {
		const pulled: string[] = [];
		async function* source(): AsyncGenerator<TenantExportPart> {
			for (const name of ["first.jsonl", "second.jsonl"]) {
				pulled.push(name);
				yield { fileName: name, records: [{ name }], endOfFile: true };
			}
		}
		const stream = tenantExportZipStream(source());
		expect(pulled).toEqual([]);

		const reader = stream.getReader();
		const chunks: Uint8Array[] = [];
		const first = await reader.read();
		if (first.value) chunks.push(first.value);
		expect(pulled).toEqual(["first.jsonl"]);
		for (let next = await reader.read(); !next.done; next = await reader.read()) chunks.push(next.value);
		expect(pulled).toEqual(["first.jsonl", "second.jsonl"]);
		const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
		const bytes = new Uint8Array(total);
		let offset = 0;
		for (const chunk of chunks) {
			bytes.set(chunk, offset);
			offset += chunk.length;
		}
		expect(Object.keys(unzipSync(bytes)).sort()).toEqual(["first.jsonl", "second.jsonl"]);
	});
});
