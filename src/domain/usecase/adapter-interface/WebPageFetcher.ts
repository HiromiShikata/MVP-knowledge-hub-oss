export type FetchedPage = { title: string; body: string };

export interface WebPageFetcher {
	fetch(url: string): Promise<FetchedPage>;
}
