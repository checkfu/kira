import { assert, describe, it } from "vitest"
import { BOT_CARRY_ON_MOST, CARRY_ON, CODE_CARRY_ON_MOST } from "@kira/board/CarryOn"
import type { CodeEvent } from "@kira/board/CodeFeed"
import { turnsOf } from "../src/CodeRun.ts"
import { hidesCommands } from "../src/TurnNotes.ts"

// What a turn says of the agent service itself: that its commands are not here yet, and that the
// turn ended at the service's limit and not in a failure.

const said = (seq: number, type: string, text = "", more: Partial<CodeEvent> = {}): CodeEvent => ({
	seq,
	id: `e${seq}`,
	type,
	at: new Date(Date.UTC(2026, 0, 1) + seq * 1000).toISOString(),
	text,
	tool: null,
	toolId: null,
	kind: null,
	isError: false,
	tokens: 0,
	...more,
})
const LIMIT = "The harness reached its tool call limit."
/** A turn from this place on, opened with these words and ended at the service's limit. */
const capped = (from: number, words: string, kind = "tool_limit") => [
	said(from, "user.message", words),
	said(from + 1, "session.error", LIMIT, { kind }),
	said(from + 2, "session.status_idle", "retries_exhausted"),
]
const shown = (events: ReadonlyArray<CodeEvent>, yes?: "a coding session") =>
	turnsOf(events, null, undefined, yes).map((turn) => [turn.state, turn.capped, turn.items.length])

describe("a turn that ended at the service's limit", () => {
	it("went on in a new turn, and did not fail", () => {
		assert.deepStrictEqual(
			shown([...capped(1, "Check them all"), said(4, "user.message", CARRY_ON)]),
			[
				["done", "Reached the service's limit of 64 steps, so it went on in a new turn.", 0],
				["running", undefined, 0],
			],
		)
		assert.deepStrictEqual(
			shown([...capped(1, "Go", "model_request_timeout"), said(4, "user.message", CARRY_ON)])[0],
			["done", "Reached the service's time limit, so it went on in a new turn.", 0],
		)
	})

	it("says only that until it is carried on", () => {
		assert.deepStrictEqual(shown(capped(1, "Check them all")), [
			["done", "Reached the service's limit of 64 steps.", 0],
		])
	})

	it("failed once it was carried on as often as it is, in a conversation and in a session", () => {
		for (const [most, yes] of [
			[BOT_CARRY_ON_MOST, undefined],
			[CODE_CARRY_ON_MOST, "a coding session"],
		] as const) {
			const turns = Array.from({ length: most + 1 }, (_, index) =>
				capped(1 + index * 3, index === 0 ? "Check them all" : CARRY_ON),
			).flat()
			const all = shown(turns, yes)
			assert.deepStrictEqual(all.at(-1), [
				"failed",
				`Reached the service's limit of 64 steps, after it went on by itself ${most} times.`,
				0,
			])
			assert.deepStrictEqual(
				all.slice(0, -1).map(([state]) => state),
				Array.from({ length: most }, () => "done"),
			)
		}
	})

	it("failed, where what went wrong was something else", () => {
		assert.deepStrictEqual(shown(capped(1, "Check them all", "internal_error")), [
			["failed", undefined, 1],
		])
	})

	// KIR-834: the model not answering is said in plain words, the service's own kept behind them
	it("failed, where the model did not answer: its words are the turn's failure, not a line of its answer", () => {
		const turns = turnsOf(capped(1, "Check them all", "model_request_failed_error"), null)
		assert.deepStrictEqual(
			turns.map((turn) => [turn.state, turn.items.length, turn.failure]),
			[["failed", 0, { said: "The model service didn't answer. Try again.", raw: LIMIT }]],
		)
	})
})

describe("whether a turn's commands are still to come", () => {
	const asked = said(1, "user.message", "Check them all")
	const command = said(2, "agent.tool_use", "ls", { tool: "bash", toolId: "t1" })
	const hidden = (events: ReadonlyArray<CodeEvent>, last = true) => {
		const turn = turnsOf(events, null).at(-1)
		return turn !== undefined && hidesCommands(turn, last)
	}

	it("is so while it works and none is here, though it has said something", () => {
		assert.isTrue(hidden([asked]))
		assert.isTrue(hidden([asked, said(2, "agent.message", "I'll look.")]))
	})

	it("is not once one came, once it is over, or with another turn after it", () => {
		assert.isFalse(hidden([asked, command]))
		assert.isFalse(hidden([asked, said(2, "session.status_idle", "end_turn")]))
		assert.isFalse(hidden([asked], false))
	})
})
