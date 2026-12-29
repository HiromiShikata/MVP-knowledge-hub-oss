import { type ApiEnvironment, handleApiRequest } from "./adapter/endpoint/rest/index";
import { handleScheduled } from "./adapter/endpoint/scheduled/index";

export default {
	fetch: async (request: Request, environment: ApiEnvironment) => {
		if (new URL(request.url).pathname.startsWith("/api/")) return handleApiRequest(request, environment);
		return new Response("Not found", { status: 404 });
	},
	scheduled: async (_controller: ScheduledController, environment: ApiEnvironment) => handleScheduled(environment),
};
