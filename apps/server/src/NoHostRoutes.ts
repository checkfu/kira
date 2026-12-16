import { CodeNoHost } from "@kira/wire/CodeApi"
import { NO_HOST } from "@kira/board/CodeSessions"
import * as Schema from "effect/Schema"
import * as HttpServerResponse from "effect/http/HttpServerResponse"

// Where this workspace has no agent service, every call of Code that goes to one is answered as what
// it is: there is none, and what to set. Without it such a call has no route, and a page that gets a
// 404 takes it for a server that has not yet been updated.

/** Where Code's calls are made. */
const CODE_PATH = "/api/code/"

/** The answer to a call of Code that needs an agent service, none being set up; none for any other path. */
export const noHostAnswer = (path: string): HttpServerResponse.HttpServerResponse | undefined =>
	path.startsWith(CODE_PATH)
		? HttpServerResponse.jsonUnsafe(
				Schema.encodeSync(CodeNoHost)(new CodeNoHost({ error: NO_HOST })),
				{
					status: 503,
				},
			)
		: undefined
