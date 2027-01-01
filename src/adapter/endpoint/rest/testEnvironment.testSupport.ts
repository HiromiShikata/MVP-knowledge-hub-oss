import type { D1Migration } from "cloudflare:test";

declare global {
	namespace Cloudflare {
		interface Env {
			AI: Ai;
			DB: D1Database;
			TEST_MIGRATIONS: D1Migration[];
			PAID_ACCESS_GATE?: string;
			CONTRACT_END_ENABLED?: string;
		}
	}
}
