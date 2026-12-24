import type { Board } from "@kira/board/Board"
import type { CodeSession } from "@kira/board/CodeSessionTypes"
import { trustOf } from "@kira/board/SessionBase"
import * as Effect from "effect/Effect"
import { agentConnections, serversOf, toolsetsOf } from "./AgentConnections.ts"
import type { AgentConnection } from "./AgentConnections.ts"
import type { makeCheckfu } from "./Checkfu.ts"
import { credentialCovers } from "./ToolCredentials.ts"

// The tool servers of its project that a hosted session is given: the connections someone answerable
// for each said this project's sessions may use (the board's ProjectTools.ts), read as they stand at
// each start, fork and approved plan. The sign-in is named to the agent service, which holds it; the
// vault it is in is not given to the session, so nothing else in there comes along.

/** What a session is given: the servers, the tools a person confirmed on each, and each one's sign-in. */
export interface HostedTools {
	readonly servers: ReturnType<typeof serversOf>
	readonly toolsets: ReturnType<typeof toolsetsOf>
	readonly credentials: ReadonlyArray<{
		readonly mcp_server_name: string
		readonly credential_id: string
	}>
}
export const NO_TOOLS: HostedTools = { servers: [], toolsets: [], credentials: [] }

/**
 * `mode`: how it is to go on. One that only reads (Ask, or a plan not approved yet) is given none: what
 * a tool of someone else's server changes, nobody here can tell. Nor is one on someone else's code.
 */
export const hostedToolsOf = (
	board: Board,
	checkfu: Pick<Effect.Success<ReturnType<typeof makeCheckfu>>, "credentials">,
	session: Pick<CodeSession, "id" | "project" | "base">,
	mode: CodeSession["mode"],
) =>
	Effect.gen(function* () {
		if (session.project === null || mode !== "works" || trustOf(session.base) === "foreign") {
			return NO_TOOLS
		}
		const given = board.projectTools.given(session.project, board.code.leftOutOf(session.id))
		const held: ReadonlyArray<AgentConnection> = agentConnections(
			given,
			new Set(given.map(({ id }) => id)),
		)
		if (held.length === 0) {
			return NO_TOOLS
		}
		const vault = board.settings.workspaceVaultId()
		const kept = vault === null ? [] : yield* checkfu.credentials(vault)
		return {
			servers: serversOf(held),
			toolsets: toolsetsOf(held),
			// a server that needs no sign-in has none there
			credentials: held.flatMap(({ name, url }) => {
				const found = kept.find((each) => credentialCovers(each.auth, url))
				return found === undefined ? [] : [{ mcp_server_name: name, credential_id: found.id }]
			}),
		}
	})
