import type { CodeEvent } from "@kira/board/CodeFeed"
import { assert, describe, it } from "vitest"
import { chatMenu } from "../src/bots/ChatMenu.ts"
import { shownTurns } from "../src/bots/TurnView.ts"
import { heardAlso, NOTHING_HEARD, turnsOf } from "../src/CodeRun.ts"
import type { FeedHeard } from "../src/CodeRun.ts"

// What a bot thinks on the way to an answer, for a person who asked to read it: its words are heard
// as they come, and the agent service keeps only that it thought.

const event = (seq: number, type: string, text: string): CodeEvent => ({
	seq,
	id: `e${seq}`,
	type,
	at: `2026-12-20T09:00:0${seq}.000Z`,
	text,
	tool: null,
	toolId: null,
	kind: null,
	isError: false,
	tokens: 0,
})

const partsOf = ({ events, preview }: FeedHeard, thinking: boolean) => {
	const [turn] = shownTurns([...events], turnsOf(events, preview), {
		tools: new Map(),
		costs: [],
		madeOf: () => [],
		answerer: undefined,
		thinking,
	})
	return {
		unkept: turn?.unkept,
		parts: turn?.parts.map(({ item }) => [item._tag, "body" in item ? item.body : null]),
	}
}

const asked = heardAlso(NOTHING_HEARD, [
	{ _tag: "Event", event: event(1, "user.message", "Which day?") },
	{ _tag: "Preview", id: "e2", text: "Monday is full", thinking: true },
])

describe("what a bot thinks", () => {
	it("is shown as it comes, and stays when it is stored without its words", () => {
		assert.deepStrictEqual(partsOf(asked, true).parts, [["Thinking", "Monday is full"]])
		const answered = heardAlso(asked, [
			{ _tag: "Event", event: event(2, "agent.thinking", "") },
			{ _tag: "Event", event: event(3, "agent.message", "Tuesday.") },
		])
		assert.deepStrictEqual(partsOf(answered, true), {
			unkept: false,
			parts: [
				["Thinking", "Monday is full"],
				["Text", "Tuesday."],
			],
		})
	})

	it("is said to have been, once the page is read again, and is nothing to who did not ask", () => {
		const again = heardAlso(NOTHING_HEARD, [
			{ _tag: "Event", event: event(1, "user.message", "Which day?") },
			{ _tag: "Event", event: event(2, "agent.thinking", "") },
			{ _tag: "Event", event: event(3, "agent.message", "Tuesday.") },
		])
		assert.deepStrictEqual(partsOf(again, true), { unkept: true, parts: [["Text", "Tuesday."]] })
		assert.deepStrictEqual(partsOf(again, false), { unkept: false, parts: [["Text", "Tuesday."]] })
		assert.deepStrictEqual(partsOf(asked, false).parts, [])
	})

	it("is shown and hidden from the conversation's menu", () => {
		const words = (thinking: boolean | null) =>
			chatMenu({
				narrow: false,
				main: true,
				ended: false,
				archived: false,
				exportable: false,
				browser: null,
				thinking,
			}).flatMap((entry) => ("value" in entry && entry.value === "thinking" ? [entry.label] : []))
		assert.deepStrictEqual(words(false), ["Show its thinking"])
		assert.deepStrictEqual(words(true), ["Hide its thinking"])
		assert.deepStrictEqual(words(null), [])
	})
})
