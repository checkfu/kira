import { assert, describe, it } from "vitest"
import type { CodeEvent } from "@kira/board/CodeFeed"
import { turnKeeper, turnsOf } from "../src/CodeRun.ts"
import type { Turn } from "../src/CodeRun.ts"

// A long conversation redraws a turn only when it is another object, so one that did not change
// must be the one it was.

const said = (
	seq: number,
	type: string,
	text: string,
	more: Partial<CodeEvent> = {},
): CodeEvent => ({
	seq,
	id: `e${seq}`,
	type,
	at: `2026-01-01T00:00:${String(seq).padStart(2, "0")}.000Z`,
	text,
	tool: null,
	toolId: null,
	kind: null,
	isError: false,
	tokens: 0,
	change: null,
	...more,
})

const EVENTS = [
	said(1, "user.message", "What is stuck?"),
	said(2, "agent.tool_use", "ls", { tool: "bash", toolId: "t1", kind: "execute" }),
	said(3, "agent.tool_result", "a.ts", { toolId: "t1" }),
	said(4, "agent.message", "Nothing is stuck."),
	said(5, "session.status_idle", "end_turn"),
	said(6, "user.message", "And now?"),
	said(7, "agent.tool_use", "ls", { tool: "bash", toolId: "t2", kind: "execute" }),
]

describe("the turns a page draws", () => {
	it("are the same objects while a reply comes in, but for the one it is in", () => {
		const kept = turnKeeper<Turn>()
		const before = kept(EVENTS, turnsOf(EVENTS, { id: "e8", text: "Still" }))
		const after = kept(EVENTS, turnsOf(EVENTS, { id: "e8", text: "Still nothing" }))
		assert.strictEqual(after[0], before[0])
		assert.notStrictEqual(after[1], before[1])
		assert.deepStrictEqual(after, turnsOf(EVENTS, { id: "e8", text: "Still nothing" }))
	})

	it("are the same objects when more happens in a later one", () => {
		const kept = turnKeeper<Turn>()
		const before = kept(EVENTS, turnsOf(EVENTS, null))
		const more = [...EVENTS, said(8, "agent.tool_result", "b.ts", { toolId: "t2" })]
		const after = kept(more, turnsOf(more, null))
		assert.strictEqual(after[0], before[0])
		// its call has its answer now
		assert.notStrictEqual(after[1], before[1])
		assert.deepStrictEqual(after, turnsOf(more, null))
	})

	it("are not another conversation's", () => {
		const kept = turnKeeper<Turn>()
		const before = kept(EVENTS, turnsOf(EVENTS, null))
		const other = EVENTS.map((event) => ({ ...event }))
		assert.notStrictEqual(kept(other, turnsOf(other, null))[0], before[0])
	})

	it("an older session's review answer renders as a plain tool call", () => {
		const events = [
			said(1, "user.message", "Look them over"),
			said(2, "agent.custom_tool_use", '{"findings":[]}', {
				tool: "report_review",
				toolId: "t1",
				kind: "other",
			}),
			said(3, "session.status_idle", "end_turn"),
		]
		const [turn] = turnsOf(events, null)
		const calls = turn?.items.flatMap((item) => (item._tag === "Tools" ? item.calls : [])) ?? []
		assert.deepStrictEqual(
			calls.map((call) => [call.kind, call.target]),
			[["read", '{"findings":[]}']],
		)
	})
})
