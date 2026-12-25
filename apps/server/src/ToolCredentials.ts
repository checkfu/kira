import { connectionAtOf, covers, toolProblem } from "@kira/board/AutomationTools"
import type { Graph } from "@kira/board/AutomationGraph"
import type { Board } from "@kira/board/Board"
import { isServerOf } from "@kira/board/Connections"
import type { Connection } from "@kira/board/Connections"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import type { CheckfuError } from "./Checkfu.ts"
import { isRecord } from "@kira/board/JsonValues"

type Node = Graph["nodes"][string]

/** What the host is asked of a tool: the credentials of a vault, and whether a graph's tools can be reached. */
interface Host {
	readonly credentials: (
		vault: string,
	) => Effect.Effect<ReadonlyArray<KeptCredential>, CheckfuError>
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
const credentialCovers = (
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

/** What kira writes beside a credential it keeps for a connection: which one it is for. */
export const KEPT_FOR = "kira_connection"

/** A credential of a vault, as far as finding a connection's own goes. */
export interface KeptCredential {
	readonly id: string
	readonly created_at?: string | undefined
	readonly auth: Parameters<typeof credentialCovers>[0]
	readonly metadata?: Readonly<Record<string, string>> | null | undefined
}

type Account = Pick<Connection, "id" | "server" | "createdAt" | "state" | "updatedAt">

/** Whether a credential could be a connection's though it names none: not one kira keeps for something else. */
const mayBeUnnamed = ({ metadata }: KeptCredential) =>
	metadata?.[KEPT_FOR] === undefined &&
	[undefined, "connection", "oauth"].includes(metadata?.["kira_key"])

/**
 * Whose a credential with no name is, of the connections ever made at its address. Where there was
 * one, its. Where there were more, the oldest of those connected when it was kept: never one made
 * since, which may be another person's account. Nobody's where that can't be told.
 */
const holderOf = (
	credential: KeptCredential,
	there: ReadonlyArray<Account>,
): Account | undefined => {
	if (there.length === 1) {
		return there[0]
	}
	const kept = Date.parse(credential.created_at ?? "")
	return there
		.filter(
			(each) => each.createdAt <= kept && (each.state !== "disconnected" || each.updatedAt > kept),
		)
		.toSorted((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))
		.at(0)
}

interface Owned<C> {
	readonly named: ReadonlyArray<C>
	readonly unnamed: ReadonlyArray<C>
}
/** Those of a vault at a connection's address that say they are its own, and those that say nothing and are. */
const ownOf = <C extends KeptCredential>(
	held: ReadonlyArray<C>,
	connection: Pick<Connection, "id" | "server">,
	all: ReadonlyArray<Account>,
): Owned<C> => {
	const covering = held.filter((each) => credentialCovers(each.auth, connection.server))
	const there = all.filter((each) => covers(each.server, connection.server, "exact"))
	return {
		named: covering.filter((each) => each.metadata?.[KEPT_FOR] === connection.id),
		unnamed: covering.filter(
			(each) => mayBeUnnamed(each) && holderOf(each, there)?.id === connection.id,
		),
	}
}

/**
 * The credentials a vault holds for one connection. Two connections may be two accounts at the same
 * address, so the address alone does not say whose a credential is: kira names the connection when it
 * keeps one. `all` is every connection of the same owner, disconnected ones too: one with no name
 * (kept before that, or put there by hand) is found among them.
 */
export const credentialsOf = <C extends KeptCredential>(
	held: ReadonlyArray<C>,
	connection: Pick<Connection, "id" | "server">,
	all: ReadonlyArray<Account>,
): ReadonlyArray<C> => {
	const { named, unnamed } = ownOf(held, connection, all)
	return named.length > 0 ? named : unnamed
}

/** Whether kira put a credential there for a connection: not by hand, nor for something else. */
const keptForOne = ({ metadata }: KeptCredential) =>
	metadata?.[KEPT_FOR] !== undefined ||
	metadata?.["kira_key"] === "connection" ||
	metadata?.["kira_key"] === "oauth"

/**
 * Of what a vault holds, what nothing needs once a connection is disconnected or signed in to again:
 * all that kira kept for it, but what one still connected could be using too (an address that covers
 * both), and what someone put there by hand. What this answers is removed for good.
 */
export const leavingWith = <C extends KeptCredential>(
	held: ReadonlyArray<C>,
	connection: Pick<Connection, "id" | "server">,
	all: ReadonlyArray<Account>,
): ReadonlyArray<C> => {
	const every = (each: Pick<Connection, "id" | "server">) => {
		const { named, unnamed } = ownOf(held, each, all)
		return [...named, ...unnamed]
	}
	const needed = new Set(
		all
			.filter((each) => each.id !== connection.id && each.state !== "disconnected")
			.flatMap((each) => every(each).map(({ id }) => id)),
	)
	return every(connection).filter((each) => keptForOne(each) && !needed.has(each.id))
}

/** Of a connection's credentials, the last kept: where it was signed in to again, that one stands. */
const newestOf = (credentials: ReadonlyArray<KeptCredential>): KeptCredential | undefined =>
	credentials.toSorted((a, b) => (b.created_at ?? "").localeCompare(a.created_at ?? "")).at(0)

/** Which credential signs in each of an agent's servers, as the host takes it. */
export interface SignIn {
	readonly mcp_server_name: string
	readonly credential_id: string
}

/**
 * The sign-ins of the servers an agent holds, each named: two accounts of one app have one address,
 * and the vault it is in is not the session's. One that needs no sign-in has none here. `kept` is what
 * the vault of a connection's owner holds.
 */
export const signInsOf = (
	board: Pick<Board, "connections">,
	servers: ReadonlyArray<{ readonly name: string }>,
	connections: ReadonlyArray<Connection>,
	kept: (owner: string) => ReadonlyArray<KeptCredential>,
): ReadonlyArray<SignIn> =>
	servers.flatMap(({ name }) => {
		const connection = connections.find((each) => isServerOf(each, name))
		if (connection === undefined) {
			return []
		}
		const { owner } = connection
		const found = newestOf(credentialsOf(kept(owner), connection, board.connections.list(owner)))
		return found === undefined ? [] : [{ mcp_server_name: name, credential_id: found.id }]
	})

/**
 * The credential the host holds for a connection, in the vault of the bot it belongs to, found now:
 * exactly one, or why not, in words. Nothing of it is kept.
 */
const credentialFor = (
	board: Board,
	host: Host,
	{ id, owner, server }: Connection,
): Effect.Effect<
	| { readonly server: string; readonly vault: string; readonly credential: string }
	| { readonly why: string; readonly keyless?: true },
	CheckfuError
> =>
	Effect.gen(function* () {
		/** Its own, one: of several kira kept for it the last, but of several from elsewhere no guess. */
		const its = (held: ReadonlyArray<KeptCredential>) => {
			const found = credentialsOf(held, { id, server }, board.connections.list(owner))
			return found.some((each) => each.metadata?.[KEPT_FOR] === id)
				? found.filter((each) => each === newestOf(found))
				: found
		}
		// the workspace's own connections keep their credential in the workspace's vault on the
		// agent service, whose id the workspace remembers; null until it was made there once
		if (owner === "workspace") {
			const vault = board.settings.workspaceVaultId()
			if (vault === null) {
				return {
					why: `The connection to ${server} is the workspace's, and the workspace has no vault on the agent service yet: connect the app again, or ask for it to be made.`,
				}
			}
			const credentials = its(yield* host.credentials(vault))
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
			return { server, vault, credential: credentials[0]?.id ?? "" }
		}
		const on = board.hosted.onHost(owner)
		if (on === null) {
			return {
				why: `The connection to ${server} belongs to a bot that is not on the agent service, so a tool step can't call it.`,
			}
		}
		const credentials = its(yield* host.credentials(on.vault))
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
		const given = yield* credentialFor(board, host, connection)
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
	/** the bot the automation runs as, and its person: a connection is theirs to use, or it is not used */
	{ bot, person }: { readonly bot: string; readonly person: string | undefined },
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
					person,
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
			const given = yield* credentialFor(board, host, held)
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
