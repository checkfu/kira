import * as Cloudflare from "@alchemy.run/cloudflare"
import * as Effect from "effect/Effect"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import { CONNECT_PATH, MCP_PATH, pathOf, workspace } from "./Workspace.ts"

/**
 * The server: the one way in to the workspace object. It has no public
 * address. The app's worker and the door's worker reach it, each after its
 * own gate has named the caller in the request's headers, and it hands the
 * request to the object, which holds the board and answers everything.
 */
export default class KiraServer extends Cloudflare.Worker<KiraServer>()(
	"KiraServer",
	{
		main: import.meta.url,
		workersDev: false,
		compatibility: { flags: ["global_fetch_strictly_public"] },
	},
	Effect.gen(function* () {
		const board = yield* workspace
		return {
			fetch: Effect.gen(function* () {
				const request = yield* HttpServerRequest
				const path = pathOf(request.url)
				if (path.startsWith("/api/") || path === MCP_PATH || path === CONNECT_PATH) {
					return yield* board().fetch(request).pipe(Effect.orDie)
				}
				return HttpServerResponse.text("Not Found", { status: 404 })
			}),
		}
	}).pipe(Effect.provide(Cloudflare.Telemetry())),
) {}
