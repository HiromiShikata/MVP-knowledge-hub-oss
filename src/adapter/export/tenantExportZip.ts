import { Zip, ZipDeflate } from "fflate";
import type { TenantExportPart } from "../../domain/usecase/TenantDataExportUseCase";

const encoder = new TextEncoder();

export const tenantExportZipStream = (parts: AsyncIterator<TenantExportPart>): ReadableStream<Uint8Array> => {
	let zip: Zip | null = null;
	let openFile: ZipDeflate | null = null;
	let enqueued = 0;
	return new ReadableStream<Uint8Array>({
		start(controller) {
			zip = new Zip((error, chunk, final) => {
				if (error) {
					controller.error(error);
					return;
				}
				enqueued += 1;
				controller.enqueue(chunk);
				if (final) controller.close();
			});
		},
		async pull() {
			enqueued = 0;
			while (enqueued === 0) {
				const next = await parts.next();
				if (next.done) {
					zip?.end();
					return;
				}
				const part = next.value;
				if (!openFile) {
					openFile = new ZipDeflate(part.fileName, { level: 6 });
					zip?.add(openFile);
				}
				const lines = part.records.map((record) => `${JSON.stringify(record)}\n`).join("");
				openFile.push(encoder.encode(lines), part.endOfFile);
				if (part.endOfFile) openFile = null;
			}
		},
		async cancel() {
			await parts.return?.(undefined);
		},
	});
};
