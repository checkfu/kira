import { botAtOf } from "@kira/board/AutomationStepBots"
import { DECIDE_BOUNDARY_AT, DECIDER_AT } from "@kira/board/AutomationDecide"
import type { Graph } from "@kira/board/AutomationGraph"
import type { Board } from "@kira/board/Board"
import * as Effect from "effect/Effect"
import { newBoundary } from "./AutomationAct.ts"
import type { CheckfuError } from "./Checkfu.ts"
import { isRecord } from "@kira/board/JsonValues"

type Node = Graph["nodes"][string]
interface Agents {
	readonly agentVersion: (agent: string) => Effect.Effect<number, CheckfuError>
	/** the agent that answers decisions with this model, or the host's first for a bot with none */
	readonly decider: (
		model: string | null,
	) => Effect.Effect<{ readonly agent: string; readonly version: number }, CheckfuError>
}

/** Whether a node asks a decision, by the placeholder that stands for who answers it. */
const asksDecision = (node: Node): boolean =>
	isRecord(node["agent"]) && node["agent"]["id"] === DECIDER_AT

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
 * A decision is answered by the model of `as`, the bot the automation runs as, with no tools.
 */
export const withStepBots = (
	board: Board,
	host: Agents,
	graph: Graph,
	as: string,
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
		const decider = Object.values(graph.nodes).some(asksDecision)
			? yield* host.decider(board.hosted.get(as)?.model ?? null)
			: undefined
		const boundary = yield* newBoundary
		return {
			graph: {
				...graph,
				nodes: Object.fromEntries(
					Object.entries(graph.nodes).map(([id, node]) => {
						if (decider !== undefined && asksDecision(node)) {
							const { agent, version } = decider
							const prompt = node["prompt"]
							return [
								id,
								{
									...node,
									agent: { type: "agent", id: agent, version },
									...(typeof prompt === "string"
										? { prompt: prompt.replaceAll(DECIDE_BOUNDARY_AT, boundary) }
										: {}),
								},
							]
						}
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
