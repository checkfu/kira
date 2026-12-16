import { makeBoard } from "@kira/board/Board"
import type { Graph } from "@kira/board/AutomationGraph"
import type { Board } from "@kira/board/Board"
import { person } from "@kira/board/Values"
import { Effect } from "effect"
import { assert, describe, it } from "vitest"
import { withStepBots } from "../src/StepBots.ts"
import { memory } from "../../../packages/board/test/sqlite.ts"

// A step names its own bot, or the automation's default; the automation's default may be none at
// all (bot: ""), where every agent step that names a bot is sent as that bot's own session and a
// step that names none runs on the host's first agent.

const REX = `agent_${"a".repeat(32)}`
const MIA = `agent_${"d".repeat(32)}`

const world = () => {
	const board = makeBoard(memory())
	board.people.join("bea@example.com", "Bea", person("bea@example.com", 1))
	board.hosted.make(
		{ id: REX, name: "Rex", emoji: "🦖", instructions: "", model: "anthropic/model-1" },
		person("bea@example.com", 2),
		null,
	)
	board.hosted.made(REX, { agent: "agt_rex", vault: "vlt_rex", keyDigest: "d1" }, 3)
	board.hosted.make(
		{ id: MIA, name: "Mia", emoji: "🐱", instructions: "" },
		person("bea@example.com", 3),
		null,
	)
	board.hosted.made(MIA, { agent: "agt_mia", vault: "vlt_mia", keyDigest: "d2" }, 3)
	return board
}

const host = {
	agentVersion: () => Effect.succeed(7),
	decider: (model: string | null) =>
		Effect.succeed({ agent: model === null ? "agt_first" : "agt_model", version: 1 }),
}

/** A graph whose agent node names a step bot, beside one that names none. */
const graphOf = (): Graph => ({
	start: "named",
	nodes: {
		named: {
			type: "agent",
			agent: { type: "agent", id: `kira-step-bot:${REX}`, version: 1 },
			vault_ids: [`kira-step-bot:${REX}`],
			prompt: "Say rex.",
			then: { done: null, needs_action: null, error: null },
		},
		plain: {
			type: "agent",
			prompt: "Say any.",
			then: { done: null, needs_action: null, error: null },
		},
		decide: {
			type: "agent",
			agent: { type: "agent", id: "kira-decider", version: 1 },
			prompt: "Pick.",
			then: { done: null, needs_action: null, error: null },
		},
	},
})

describe("withStepBots", () => {
	it("sends a step's own bot's agent and vault, as placeholders name them", async () => {
		const board = world()
		const made = await Effect.runPromise(withStepBots(board, host, graphOf(), MIA))
		assert.isTrue("graph" in made)
		if (!("graph" in made)) {
			return
		}
		const named = made.graph.nodes["named"]
		assert.deepStrictEqual(named?.agent, { type: "agent", id: "agt_rex", version: 7 })
		assert.deepStrictEqual(named?.vault_ids, ["vlt_rex"])
	})

	it("answers a decision with the bot's model, or the host's first when the automation names none", async () => {
		const board = world()
		const withBot = await Effect.runPromise(withStepBots(board, host, graphOf(), REX))
		assert.isTrue("graph" in withBot)
		if ("graph" in withBot) {
			assert.deepStrictEqual(withBot.graph.nodes["decide"]?.agent, {
				type: "agent",
				id: "agt_model",
				version: 1,
			})
		}
		const withNone = await Effect.runPromise(withStepBots(board, host, graphOf(), ""))
		assert.isTrue("graph" in withNone)
		if ("graph" in withNone) {
			assert.deepStrictEqual(withNone.graph.nodes["decide"]?.agent, {
				type: "agent",
				id: "agt_first",
				version: 1,
			})
		}
	})

	it("refuses a step bot that is not on the host yet, and names it", async () => {
		const board: Board = world()
		board.hosted.make(
			{ id: `agent_${"f".repeat(32)}`, name: "Late", emoji: "🐢", instructions: "" },
			person("bea@example.com", 4),
			null,
		)
		const base = graphOf()
		const graph: Graph = {
			...base,
			nodes: {
				...base.nodes,
				named: {
					type: "agent",
					agent: { type: "agent", id: `kira-step-bot:${`agent_${"f".repeat(32)}`}`, version: 1 },
					vault_ids: [`kira-step-bot:${`agent_${"f".repeat(32)}`}`],
					prompt: "Say late.",
					then: { done: null, needs_action: null, error: null },
				},
			},
		}
		const made = await Effect.runPromise(withStepBots(board, host, graph, MIA))
		assert.isTrue("why" in made && made.why.includes("Late"))
	})
})
