export const minimumEvidenceCoverage = 0.3;
export const maximumEvidenceDocuments = 5;
export const maximumSearchCandidates = 50;
export const maximumQuestionCharacters = 500;

export type SearchTerms = {
	matchQuery: string | null;
	likeTerms: string[];
	coverageTerms: string[];
};

const trigramsOf = (token: string) => {
	const characters = [...token];
	const trigrams: string[] = [];
	for (let index = 0; index + 3 <= characters.length; index++) trigrams.push(characters.slice(index, index + 3).join(""));
	return trigrams;
};

export const buildSearchTerms = (question: string): SearchTerms => {
	const tokens = question
		.normalize("NFKC")
		.toLowerCase()
		.split(/[^\p{L}\p{N}]+/u)
		.filter((token) => token !== "");
	const trigrams = new Set<string>();
	const shortTerms = new Set<string>();
	for (const token of tokens) {
		const characters = [...token];
		if (characters.length >= 3) for (const trigram of trigramsOf(token)) trigrams.add(trigram);
		else shortTerms.add(token);
	}
	return {
		matchQuery: trigrams.size > 0 ? [...trigrams].map((trigram) => `"${trigram}"`).join(" OR ") : null,
		likeTerms: [...shortTerms],
		coverageTerms: [...trigrams, ...shortTerms],
	};
};

export const escapeLikePattern = (term: string) => `%${term.replace(/[\\%_]/g, (character) => `\\${character}`)}%`;

export const evidenceCoverage = (terms: SearchTerms, title: string, body: string) => {
	if (terms.coverageTerms.length === 0) return 0;
	const text = `${title}\n${body}`.normalize("NFKC").toLowerCase();
	const covered = terms.coverageTerms.filter((term) => text.includes(term)).length;
	return covered / terms.coverageTerms.length;
};
