import * as Cloudflare from "@alchemy.run/cloudflare"
import type { VersionSeen } from "@kira/board/Deploys"
import type { Seen } from "@kira/board/Errors"
import * as Effect from "effect/Effect"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import { KiraServer } from "./Server.ts"
import { CONNECT_PATH, MCP_PATH, pathOf, workspace } from "./Workspace.ts"

/**
 * The server: the one way in to the workspace object. It has no public
 * address. The app's worker and the door's worker reach it, each after its
 * own gate has named the caller in the request's headers. Everything about
 * the board goes to the workspace, which holds it.
 */
export default KiraServer.make(
	{
		main: import.meta.url,
		workersDev: false,
		compatibility: { flags: ["global_fetch_strictly_public"] },
	},
	Effect.gen(function* () {
		const board = yield* workspace
		return {
			// errors Kira's collector took from Workers' traces, for the workspace to group
			errorsSeen: (batch: ReadonlyArray<Seen>) => board().errorsSeen(batch).pipe(Effect.orDie),
			// the Worker versions it saw serve calls, for the workspace's deploys
			deploysSeen: (batch: ReadonlyArray<VersionSeen>) =>
				board().deploysSeen(batch).pipe(Effect.orDie),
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
)
