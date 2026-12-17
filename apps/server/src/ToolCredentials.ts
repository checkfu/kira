import { connectionAtOf, covers, toolProblem } from "@kira/board/AutomationTools"
import type { Graph } from "@kira/board/AutomationGraph"
import type { Board } from "@kira/board/Board"
import type { Connection } from "@kira/board/Connections"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import type { CheckfuError } from "./Checkfu.ts"
import { isRecord } from "@kira/board/JsonValues"

type Node = Graph["nodes"][string]

/** What the host is asked of a tool: the credentials of a vault, and whether a graph's tools can be reached. */
interface Host {
	readonly credentials: (vault: string) => Effect.Effect<
		ReadonlyArray<{
			readonly id: string
			readonly auth: {
				readonly mcp_server_url?: string | undefined
				readonly scope?:
					| { readonly match: string; readonly targets: ReadonlyArray<string> }
					| undefined
			}
		}>,
		CheckfuError
	>
	readonly testTools: (graph: Graph) => Effect.Effect<
		{
			readonly checked: number
			readonly problems: ReadonlyArray<{ readonly node: string; readonly problem: string }>
		},
		CheckfuError
	>
}

/** The connection a tool node's target names by placeholder. */
const connectionOf = (node: Node): string | undefined => {
	const target = node["target"]
	return node["type"] === "tool" && isRecord(target) ? connectionAtOf(target["url"]) : undefined
}

/** Whether a graph holds a tool node that still waits to be given its credential. */
export const hasTools = (graph: Graph): boolean =>
	Object.values(graph.nodes).some((node) => connectionOf(node) !== undefined)

/**
 * Whether a credential is for a server: an app's own sign-in names the server, a secret names the
 * addresses it is sent to, exactly or by prefix. Compared as addresses, never as text.
 */
export const credentialCovers = (
	auth: {
		readonly mcp_server_url?: string | undefined
		readonly scope?: { readonly match: string; readonly targets: ReadonlyArray<string> } | undefined
	},
	server: string,
): boolean =>
	(auth.mcp_server_url !== undefined && covers(auth.mcp_server_url, server, "exact")) ||
	(auth.scope !== undefined &&
		auth.scope.targets.some((target) =>
			covers(target, server, auth.scope?.match === "prefix" ? "prefix" : "exact"),
		))

/**
 * The credential the host holds for a server, in the vault of the bot the connection belongs to,
 * found now: exactly one, or why not, in words. Nothing of it is kept.
 */
const credentialFor = (
	board: Board,
	host: Host,
	owner: string,
	server: string,
): Effect.Effect<
	| { readonly server: string; readonly vault: string; readonly credential: string }
	| { readonly why: string; readonly keyless?: true },
	CheckfuError
> =>
	Effect.gen(function* () {
		// the workspace's own connections keep their credential in the workspace's vault on the
		// agent service, whose id the workspace remembers; null until it was made there once
		if (owner === "workspace") {
			const id = board.settings.workspaceVaultId()
			if (id === null) {
				return {
					why: `The connection to ${server} is the workspace's, and the workspace has no vault on the agent service yet: connect the app again, or ask for it to be made.`,
				}
			}
			const credentials = (yield* host.credentials(id)).filter((credential) =>
				credentialCovers(credential.auth, server),
			)
			if (credentials.length !== 1) {
				return credentials.length === 0
					? {
							why: `No credential in the workspace's vault on the agent service is for ${server}. If it needs a key, add one there and try again.`,
							keyless: true as const,
						}
					: {
							why: `${credentials.length} credentials in the workspace's vault are for ${server}: keep one, so a call can't be signed with the wrong one.`,
						}
			}
			return { server, vault: id, credential: credentials[0]?.id ?? "" }
		}
		const on = board.hosted.onHost(owner)
		if (on === null) {
			return {
				why: `The connection to ${server} belongs to a bot that is not on the agent service, so a tool step can't call it.`,
			}
		}
		const credentials = (yield* host.credentials(on.vault)).filter((credential) =>
			credentialCovers(credential.auth, server),
		)
		if (credentials.length !== 1) {
			return credentials.length === 0
				? {
						why: `No credential in the bot's vault on the agent service is for ${server}. If it needs a key, add one there and try again. A server that needs none can be used by the bot in a chat, but not by a tool step in an automation: the agent service calls a tool step with a credential.`,
						keyless: true as const,
					}
				: {
						why: `${credentials.length} credentials in the bot's vault on the agent service are for ${server}: keep one, so a call can't be signed with the wrong one.`,
					}
		}
		return { server, vault: on.vault, credential: credentials[0]?.id ?? "" }
	})

/**
 * Whether the host can call a tool of a connection by its name, with the credential it holds for
 * the server: null when it can (it lists tools only and makes no call), else why not. A host that
 * cannot be reached is a reason, said, never a pass: a tool is confirmed only on the host's word.
 */
export const checkTool = (
	board: Board,
	host: Host,
	connection: Connection,
	tool: string,
	/**
	 * The tools a server lists when asked with no key (McpTools.ts), or undefined where it won't say: for a
	 * server that needs no key, so none is set. Asked only when the vault holds no credential for it.
	 */
	ask?: (server: string) => Effect.Effect<ReadonlyArray<string> | undefined>,
): Effect.Effect<string | null> =>
	Effect.gen(function* () {
		const given = yield* credentialFor(board, host, connection.owner, connection.server)
		if ("why" in given) {
			if (given.keyless === true && ask !== undefined) {
				const listed = yield* ask(connection.server)
				if (listed !== undefined) {
					return listed.includes(tool)
						? null
						: `${connection.server} lists no tool called ${tool}. It lists: ${listed.slice(0, 20).join(", ")}${listed.length > 20 ? ", …" : ""}.`
				}
			}
			return given.why
		}
		const asked = yield* host.testTools({
			start: "check",
			nodes: {
				check: {
					type: "tool",
					target: { type: "mcp", url: given.server, name: tool },
					vault_id: given.vault,
					credential_id: given.credential,
					arguments: {},
					then: { out: null, error: null },
				},
			},
		})
		const problem = asked.problems.at(0)
		if (problem !== undefined) {
			return `The agent service can't call ${tool} on ${connection.server}: ${problem.problem}`
		}
		// no problem is not a pass when nothing was looked at: it must have checked the one tool sent
		return asked.checked === 1
			? null
			: `The agent service did not check ${tool} on ${connection.server}, so it is not confirmed.`
	}).pipe(
		Effect.orElseSucceed(
			() => "The agent service couldn't be reached just now, so the tool wasn't checked.",
		),
	)

/**
 * The graph with each tool node given the credential the host holds for its connection's server,
 * in the vault of the bot the connection is the bot's own: found now, by the server's address,
 * with exactly one to choose; nothing is kept. Then the host is asked whether it can reach the
 * tools. Words, naming the connection, when one can't: nothing is sent with a step that would fail.
 */
export const withTools = (
	board: Board,
	host: Host,
	graph: Graph,
	/** the bot the automation runs as: a connection is its own, or it is not used */
	bot: string,
): Effect.Effect<{ readonly graph: Graph } | { readonly why: string }, CheckfuError> =>
	Effect.gen(function* () {
		// asked again at each send: a connection that is no longer working, no longer the bot's own, or a
		// tool no longer confirmed is not signed for, whatever was true when it was turned on
		for (const [id, node] of Object.entries(graph.nodes)) {
			const connection = connectionOf(node)
			const target = node["target"]
			if (connection !== undefined && isRecord(target)) {
				// the action as the node's target names it: an openapi target has no tool name, its
				// operation is what the step calls
				const action =
					target["type"] === "openapi"
						? { _tag: "Api" as const, operation: target["operation"] ?? null }
						: typeof target["name"] === "string"
							? { _tag: "Mcp" as const, tool: target["name"], inputSchema: {} }
							: null
				const why = toolProblem(
					board.connections.get(connection),
					connection,
					action,
					bot,
					Schema.is(Schema.Json)(node["arguments"]) ? node["arguments"] : null,
				)
				if (why !== null) {
					return { why: `${id}: ${why}` }
				}
			}
		}
		const found = new Map<
			string,
			{ readonly server: string; readonly vault: string; readonly credential: string }
		>()
		for (const connection of new Set(
			Object.values(graph.nodes).flatMap((node) => connectionOf(node) ?? []),
		)) {
			const held = board.connections.get(connection)
			if (held === undefined) {
				return { why: `The connection ${connection} is gone: a tool step uses it.` }
			}
			const given = yield* credentialFor(board, host, held.owner, held.server)
			if ("why" in given) {
				return given
			}
			found.set(connection, given)
		}
		const tooled: Record<string, Node> = Object.fromEntries(
			Object.entries(graph.nodes).map(([id, node]) => {
				const connection = connectionOf(node)
				const given = connection === undefined ? undefined : found.get(connection)
				const target = node["target"]
				return [
					id,
					given === undefined || !isRecord(target)
						? node
						: {
								...node,
								target: { ...target, url: given.server },
								vault_id: given.vault,
								credential_id: given.credential,
							},
				]
			}),
		)
		// the host is asked of the tools alone: each as a node of a graph that ends after it
		const ids = Object.entries(tooled).flatMap(([id, node]) =>
			connectionOf(graph.nodes[id] ?? {}) === undefined ? [] : [[id, node] as const],
		)
		const first = ids.at(0)
		if (first !== undefined) {
			const asked = yield* host.testTools({
				start: first[0],
				nodes: Object.fromEntries(
					ids.map(([id, node]) => [id, { ...node, then: { out: null, error: null } }]),
				),
			})
			const problem = asked.problems.at(0)
			if (problem !== undefined) {
				const held = board.connections.get(connectionOf(graph.nodes[problem.node] ?? {}) ?? "")
				return {
					why: `${problem.node}: the agent service can't reach the tool${held === undefined ? "" : ` on ${held.server}`}: ${problem.problem}`,
				}
			}
			// it must have looked at every tool sent: none checked is not a pass
			if (asked.checked !== ids.length) {
				return {
					why: `The agent service checked ${asked.checked} of the ${ids.length} tools this sends, so none is sent.`,
				}
			}
		}
		return { graph: { ...graph, nodes: tooled } }
	})
