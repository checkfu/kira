import { botAtOf } from "@kira/board/AutomationStepBots"
import type { Graph } from "@kira/board/AutomationGraph"
import type { Board } from "@kira/board/Board"
import * as Effect from "effect/Effect"
import type { CheckfuError } from "./Checkfu.ts"

type Node = Graph["nodes"][string]
type Versions = { readonly agentVersion: (agent: string) => Effect.Effect<number, CheckfuError> }

const isRecord = (value: unknown): value is { readonly [key: string]: unknown } =>
	typeof value === "object" && value !== null && !Array.isArray(value)

/** The bot a node's own agent names, when its agent is a placeholder. */
const botOf = (node: Node): string | undefined => {
	const agent = node["agent"]
	return isRecord(agent) && typeof agent["id"] === "string" ? botAtOf(agent["id"]) : undefined
}

/** The bots a graph's agent nodes name for themselves. */
export const stepBotsIn = (graph: Graph): ReadonlyArray<string> => [
	...new Set(Object.values(graph.nodes).flatMap((node) => botOf(node) ?? [])),
]

/**
 * The graph with each agent node that names a bot given that bot's own agent (at the version the
 * host has now) and its own vault, so its session holds that bot's key and no other's. Words, when
 * a bot is not on the agent service yet: nothing is sent with a step that would run as another.
 */
export const withStepBots = (
	board: Board,
	host: Versions,
	graph: Graph,
): Effect.Effect<{ readonly graph: Graph } | { readonly why: string }, CheckfuError> =>
	Effect.gen(function* () {
		const found = new Map<
			string,
			{ readonly agent: string; readonly vault: string; readonly version: number }
		>()
		for (const bot of stepBotsIn(graph)) {
			const on = board.hosted.onHost(bot)
			if (on === null) {
				return {
					why: `${board.botName(bot) ?? "A bot a step is done by"} is not on the agent service yet, so a step done by it can't be sent. Pick another under Done by, or wait for it.`,
				}
			}
			// its agent has changes the host has not heard yet: the version read now would be the old
			// one, and pinned. It waits until the host has them; the twin is due again when it does.
			if (board.hosted.get(bot)?.behind === true) {
				return {
					why: `${board.botName(bot) ?? "A bot a step is done by"} is being updated on the agent service, so it waits for that.`,
				}
			}
			found.set(bot, { ...on, version: yield* host.agentVersion(on.agent) })
		}
		return {
			graph: {
				...graph,
				nodes: Object.fromEntries(
					Object.entries(graph.nodes).map(([id, node]) => {
						const bot = botOf(node)
						const on = bot === undefined ? undefined : found.get(bot)
						return [
							id,
							on === undefined
								? node
								: {
										...node,
										agent: { type: "agent", id: on.agent, version: on.version },
										vault_ids: [on.vault],
									},
						]
					}),
				),
			},
		}
	})
