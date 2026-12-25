import { CONNECTIONS_MOST, serverNameOf } from "@kira/board/Connections"
import type { Connection } from "@kira/board/Connections"
import type { SignIn } from "./ToolCredentials.ts"
import { modeAnswer } from "@kira/board/Outward"
import type { BotMode } from "@kira/board/Outward"

export { isAppServer, serverNameOf } from "@kira/board/Connections"

// What a bot's working connections are to its agent on the host: each a server it may call, with the
// tools a person confirmed, and for each whether it runs without asking or waits for a yes. Only
// confirmed tools are listed: one with no row, or a dropped one, is off. A tool that sends, posts,
// buys or deletes asks first (a tool that does not say which it is counts as one that sends); only
// a tool a person let run without asking, or a reading tool left at its starting policy, runs.

/** A connection as the agent holds it. */
export interface AgentConnection {
	/** the server's name on the agent, made from the connection's id: its tools are mcp__<name>__… */
	readonly name: string
	readonly url: string
	readonly tools: ReadonlyArray<{ readonly name: string; readonly ask: boolean }>
}

/**
 * The connections a bot's agent holds: the working ones that have a key on the host (`keyed`, by
 * connection id), each with the tools a person confirmed and not turned off. "Off" is no tool;
 * "each" asks every time; "ask" runs unless the bot's day is marked, which the agent cannot tell,
 * so it asks too unless the tool only reads; "always" runs. A careful bot asks for the first two;
 * a reviewed one asks as any other does, and kira has what waits looked at first (BotReviewing.ts).
 */
export const agentConnections = (
	connections: ReadonlyArray<Connection>,
	keyed: ReadonlySet<string>,
	mode: BotMode = "free",
): ReadonlyArray<AgentConnection> =>
	connections
		.filter((connection) => connection.state === "working" && keyed.has(connection.id))
		// the service takes twenty servers on an agent, the door among them: a bot that somehow holds more
		// (older rows, or one made working again) keeps the oldest, so no update of it is refused for one too many
		.toSorted((a, b) => a.createdAt - b.createdAt)
		.slice(0, CONNECTIONS_MOST)
		.flatMap((connection) => {
			const tools = connection.tools.flatMap((tool) =>
				tool.policy === "off"
					? []
					: [
							{
								name: tool.name,
								ask: modeAnswer(mode, tool.policy, !tool.readOnly) !== "run",
							},
						],
			)
			return tools.length === 0
				? []
				: [{ name: serverNameOf(connection), url: connection.server, tools }]
		})

/** The agent's `mcp_servers` entries for them. */
export const serversOf = (connections: ReadonlyArray<AgentConnection>) =>
	connections.map((each) => ({ type: "url", name: each.name, url: each.url }))

/** The agent's toolsets for them: every tool off unless confirmed, each with its permission policy. */
export const toolsetsOf = (connections: ReadonlyArray<AgentConnection>) =>
	connections.map((each) => ({
		type: "mcp_toolset",
		mcp_server_name: each.name,
		default_config: { enabled: false },
		configs: each.tools.map((tool) => ({
			name: tool.name,
			enabled: true,
			permission_policy: { type: tool.ask ? "always_ask" : "always_allow" },
		})),
	}))

/** What a bot's agent and its conversations hold of them, as one value to tell a change by. */
export const digestOfConnections = (
	connections: ReadonlyArray<AgentConnection>,
	signIns: ReadonlyArray<SignIn>,
): string => JSON.stringify([serversOf(connections), toolsetsOf(connections), signIns])
