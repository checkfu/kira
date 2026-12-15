import { Effect } from "effect"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { assert, describe, it } from "vitest"
import type { CodeEvent } from "@kira/board/CodeFeed"
import { turnsOf } from "../src/CodeRun.ts"
import { ToolCallGroup, toolCallSummary } from "../src/ui/uicontext/components/ToolCallGroup.ts"

// SEEN in a bot's chat: a command Kira held for approval read "Searched once, called 2 tools · 1
// failed" in red. A held command has not failed: it waits, and runs once someone approves it.

let seq = 0
const event = (type: string, more: Partial<CodeEvent> = {}): CodeEvent => ({
	seq: (seq += 1),
	id: `e${seq}`,
	type,
	at: "2026-01-01T00:00:00Z",
	text: "",
	tool: null,
	toolId: null,
	kind: null,
	isError: false,
	tokens: 0,
	...more,
})

/** A turn with three calls: one ran, one Kira held for approval, and one really failed. */
const TURN = [
	event("user.message", { text: "Archive the old issues" }),
	event("session.status_running"),
	event("agent.mcp_tool_use", { id: "c_ran", toolId: "c_ran", tool: "search", text: "old" }),
	event("agent.mcp_tool_result", { toolId: "c_ran", text: "2 found" }),
	event("agent.mcp_tool_use", { id: "c_held", toolId: "c_held", tool: "act", text: "KIR-1" }),
	event("agent.mcp_tool_result", {
		toolId: "c_held",
		isError: true,
		text: JSON.stringify({
			refused: "NeedsApproval",
			reason: "This waits for a person's approval.",
		}),
	}),
	event("agent.mcp_tool_use", { id: "c_failed", toolId: "c_failed", tool: "act", text: "KIR-2" }),
	event("agent.mcp_tool_result", {
		toolId: "c_failed",
		isError: true,
		text: JSON.stringify({ refused: "NotFound", reason: "There is no such issue." }),
	}),
	event("agent.message", { text: "One waits for your approval; KIR-2 doesn't exist." }),
	event("session.status_idle", { text: "end_turn" }),
]

const callsOf = (events: ReadonlyArray<CodeEvent>) =>
	turnsOf(events, null).flatMap((turn) =>
		turn.items.flatMap((item) => (item._tag === "Tools" ? item.calls : [])),
	)

describe("a call Kira held for approval", () => {
	it("waits, past its turn, and is said as waiting: only a real failure is counted as failed", () => {
		const calls = callsOf(TURN)
		assert.deepStrictEqual(
			calls.map((call) => [call.id, call.status]),
			[
				["c_ran", "succeeded"],
				["c_held", "held"],
				["c_failed", "failed"],
			],
		)
		assert.strictEqual(toolCallSummary(calls), "Searched once, called 1 tool, 1 waits for approval")
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(ToolCallGroup, { id: "turn", calls }), (s) => {
					const header = HtmlLocator.role("button", { expanded: false })
					s.expect(header).toHaveText("Searched once, called 1 tool, 1 waits for approval1 failed")
				}),
			),
		)
	})

	it("gives way to the session's own ask: while it asks, the header says what it wants", () => {
		const calls = [
			{ id: "held", kind: "other" as const, target: "KIR-1", status: "held" as const },
			{ id: "asks", kind: "create" as const, target: "notes.txt", status: "waiting" as const },
		]
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(ToolCallGroup, { id: "turn", calls }), (s) => {
					s.expect(HtmlLocator.role("button", { expanded: false })).toHaveText(
						"Wants to create notes.txt",
					)
				}),
			),
		)
	})

	// SEEN in a new bot's chat: it read the commands with describe, then filed an issue. The group
	// said "1 waits for approval" and nothing waited anywhere: describe's answer lists every refusal
	// a call can get, NeedsApproval among them, and was read as one
	it("is the door's answer itself: a list of what refusals mean is not one, and a batch's held line is", () => {
		const turn = [
			event("user.message", { text: "File an issue titled 'Moss bash check'" }),
			event("session.status_running"),
			event("agent.mcp_tool_use", { id: "c_describe", toolId: "c_describe", tool: "describe" }),
			event("agent.mcp_tool_result", {
				toolId: "c_describe",
				text: JSON.stringify({
					commands: [{ name: "IssueFile", does: "Files an issue.", input: {} }],
					refusals: [
						{ refused: "NotFound", reason: "There is no such thing." },
						{ refused: "NeedsApproval", reason: "This waits for a person's approval." },
					],
					mentions: "",
				}),
			}),
			event("agent.mcp_tool_use", { id: "c_many", toolId: "c_many", tool: "act_many", text: "" }),
			event("agent.mcp_tool_result", {
				toolId: "c_many",
				text: JSON.stringify([
					{ index: 0, key: null, done: "Filed KIR-20." },
					{ index: 1, key: null, refused: "NeedsApproval", reason: "This waits for a yes." },
				]),
			}),
			event("agent.message", { text: "I filed KIR-20." }),
			event("session.status_idle", { text: "end_turn" }),
		]
		assert.deepStrictEqual(
			callsOf(turn).map((call) => [call.id, call.status]),
			[
				["c_describe", "succeeded"],
				["c_many", "held"],
			],
		)
	})
})
