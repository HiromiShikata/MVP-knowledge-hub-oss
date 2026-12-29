export const maximumDocumentCharacters = 200_000;

export const normalizeDocumentText = (text: string) =>
	text
		.normalize("NFKC")
		.replace(/[ \t\f\v\r]+/g, " ")
		.replace(/\n{3,}/g, "\n\n")
		.trim();

export const contentHashOf = async (title: string, body: string) => {
	const bytes = new TextEncoder().encode(`${title}\n${body}`);
	const digest = await crypto.subtle.digest("SHA-256", bytes);
	return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
};
