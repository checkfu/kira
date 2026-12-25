import type { MachineServer, ServerTried } from "@kira/wire/MachineApi"
import { oneLine } from "@kira/wire/MachineApi"
import { McpClient, McpProtocol } from "effect/ai"
import * as Effect from "effect/Effect"
import type { HttpClient } from "effect/http/HttpClient"
import * as ChildProcess from "effect/process/ChildProcess"
import type { ChildProcessSpawner } from "effect/process/ChildProcessSpawner"

// The tool servers a session's project names, as its agent on this machine is given them. The values
// of their secrets are read here, from this program's own environment, and go to the agent alone.

/** A server as an agent takes it at its session's start. */
export type AgentServer =
	| {
			readonly type: "http"
			readonly name: string
			readonly url: string
			readonly headers: ReadonlyArray<{ readonly name: string; readonly value: string }>
	  }
	| {
			readonly name: string
			readonly command: string
			readonly args: ReadonlyArray<string>
			readonly env: ReadonlyArray<{ readonly name: string; readonly value: string }>
	  }

/** The value of one of this machine's environment variables; none for one unset or empty. */
export type Variables = (name: string) => string | undefined

const unsetIn = (server: MachineServer, variables: Variables): ReadonlyArray<string> => [
	...new Set(server.values.flatMap(({ from }) => ((variables(from) ?? "") === "" ? [from] : []))),
]

const agentServer = (server: MachineServer, variables: Variables): AgentServer => {
	const { name } = server
	return server._tag === "Http"
		? {
				type: "http",
				name,
				url: server.url,
				headers: server.values.map(({ header, from }) => ({
					name: header,
					value: variables(from) ?? "",
				})),
			}
		: {
				name,
				command: server.command,
				args: server.args,
				env: server.values.map((value) => ({
					name: value.name,
					value: variables(value.from) ?? "",
				})),
			}
}

/** The servers an agent is given, and why each other one is not. */
export const serversFor = (options: {
	readonly servers: ReadonlyArray<MachineServer>
	readonly allowed: (server: MachineServer) => Effect.Effect<boolean>
	readonly variables: Variables
	/** the agent takes servers over HTTP */
	readonly http: boolean
}) =>
	Effect.map(
		Effect.forEach(options.servers, (server) =>
			Effect.map(options.allowed(server), (allowed) => {
				const unset = unsetIn(server, options.variables)
				const why = !allowed
					? "this machine's owner has not allowed it here. Run `bun connector setup` on it."
					: server._tag === "Http" && !options.http
						? "this agent takes no servers over HTTP."
						: unset.length > 0
							? `${unset.join(", ")} ${unset.length === 1 ? "is" : "are"} not set where the connector runs.`
							: null
				return { server, why }
			}),
		),
		(all) => ({
			given: all.flatMap(({ server, why }) =>
				why === null ? [agentServer(server, options.variables)] : [],
			),
			left: all.flatMap(({ server, why }) => (why === null ? [] : [`${server.name}: ${why}`])),
		}),
	)

/** An agent's servers and one of this machine's, under a name none of them has: an agent keeps one of a name. */
export const withOneMore = (
	given: ReadonlyArray<AgentServer>,
	more: AgentServer,
): ReadonlyArray<AgentServer> => {
	let { name } = more
	for (let next = 2; given.some((each) => each.name === name); next += 1) {
		name = `${more.name}_${next}`
	}
	return [...given, { ...more, name }]
}

const TAKES = "30 seconds"
/** Newest first: a server answers one revision, and which is not known before it is asked. */
const REVISIONS = [McpProtocol.v2025_11_25, McpProtocol.v2025_06_18, McpProtocol.v2025_03_26]
const DETAIL_MOST = 300

/** A tool's words as its person reads them: on one line, and no longer than this. */
export const asListed = (words: string): string => oneLine(words).slice(0, 500)

/** Tries a server as an agent would use it, and lists its tools. Only one its owner allowed is tried. */
export const tryServer = (
	server: MachineServer,
	variables: Variables,
): Effect.Effect<ServerTried, never, HttpClient | ChildProcessSpawner> =>
	Effect.gen(function* () {
		const unset = unsetIn(server, variables)
		if (unset.length > 0) {
			return { _tag: "Unset", variables: unset } as const
		}
		const as = agentServer(server, variables)
		const over = (protocol: (typeof REVISIONS)[number]) =>
			Effect.gen(function* () {
				const transport = yield* "url" in as
					? McpClient.http({
							url: as.url,
							protocol,
							headers: Object.fromEntries(as.headers.map(({ name, value }) => [name, value])),
						})
					: McpClient.stdio({
							protocol,
							command: ChildProcess.make(as.command, as.args, {
								env: Object.fromEntries(as.env.map(({ name, value }) => [name, value])),
								extendEnv: true,
							}),
						})
				const client = yield* McpClient.make({ name: "kira", version: "1" }).pipe(
					Effect.provideService(McpClient.Transport, transport),
				)
				return yield* client.listTools()
			}).pipe(Effect.scoped)
		const tools = yield* Effect.firstSuccessOf(REVISIONS.map(over))
		return {
			_tag: "Lists",
			tools: tools.slice(0, 200).map(({ name, description }) => ({
				name: oneLine(name).slice(0, 200),
				description: asListed(description ?? ""),
			})),
		} as const
	}).pipe(
		Effect.timeout(TAKES),
		Effect.catch((error) =>
			Effect.succeed({
				_tag: "Failed",
				// a server may say back what it was sent: never a secret of this machine
				detail: server.values
					.map(({ from }) => variables(from) ?? "")
					.filter((value) => value !== "")
					.reduce((said, value) => said.replaceAll(value, "…"), oneLine(error.message))
					.slice(0, DETAIL_MOST),
			} as const),
		),
	)
