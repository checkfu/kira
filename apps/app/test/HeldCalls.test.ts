import { Effect } from "effect"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import type { CodeEvent } from "@kira/board/CodeFeed"
import type { Approval } from "@kira/board/Approvals"
import { turnsOf, withAnswers } from "../src/CodeRun.ts"
import { ToolCallGroup, toolCallSummary } from "../src/ui/uicontext/components/ToolCallGroup.ts"

// SEEN in a bot's chat: a command kira held for approval read "Searched once, called 2 tools · 1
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

/** A turn with three calls: one ran, one kira held for approval, and one really failed. */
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

describe("a call kira held for approval", () => {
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

	// SEEN under a picture no key was there for: {"refused":"NotAllowedHere","reason":"This workspace …"}
	it("gives a refusal's reason in its words, and any other failure as it came", () => {
		const said = callsOf(TURN).find((call) => call.id === "c_failed")?.output
		assert.strictEqual(said, "There is no such issue.")
		const other = '{"refused":"by a server of its own"}'
		const [call] = callsOf([
			event("user.message", { text: "Go" }),
			event("agent.mcp_tool_use", { id: "c1", toolId: "c1", tool: "act" }),
			event("agent.mcp_tool_result", { toolId: "c1", isError: true, text: other }),
		])
		assert.strictEqual(call?.output, other)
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

/** A turn whose bot asked to start a coding session: describe read first, then act, held as approval_1. */
const ASKED = [
	event("user.message", { text: "Start a coding session on the login bug" }),
	event("session.status_running"),
	event("agent.mcp_tool_use", {
		id: "c_search",
		toolId: "c_search",
		tool: "search",
		text: "login",
	}),
	event("agent.mcp_tool_result", { toolId: "c_search", text: "1 found" }),
	event("agent.mcp_tool_use", { id: "c_describe", toolId: "c_describe", tool: "describe" }),
	event("agent.mcp_tool_result", {
		toolId: "c_describe",
		text: JSON.stringify({
			commands: [],
			refusals: [{ refused: "NeedsApproval", reason: "This waits for a person's approval." }],
			mentions: "",
		}),
	}),
	event("agent.mcp_tool_use", { id: "c_start", toolId: "c_start", tool: "act", text: "CodeStart" }),
	event("agent.mcp_tool_result", {
		toolId: "c_start",
		isError: true,
		text: JSON.stringify({
			refused: "NeedsApproval",
			reason:
				"This waits for Bea's yes in kira: it starts a coding session on kira's host for them (approval approval_1). They answer it in this chat, under your answer, or in their inbox.",
		}),
	}),
	event("agent.message", { text: "Please approve it in kira." }),
	event("session.status_idle", { text: "end_turn" }),
]

/** approval_1 as the board lists it, in `state`. */
const approval = (state: Approval["state"], result: string | null = null): Approval => ({
	id: "approval_1",
	bot: "agent_moss",
	client: null,
	for: "bea@example.com",
	day: "2026-01-01",
	command: "CodeStart",
	why: "Moss asks to start a coding session.",
	shown: "CodeStart",
	askedIn: null,
	state,
	askedAt: 1,
	answeredBy: state === "asked" ? null : "bea@example.com",
	answeredAt: state === "asked" ? null : 2,
	result,
})

const answered = (approvals: ReadonlyArray<Approval>) =>
	withAnswers(turnsOf(ASKED, null), ASKED, approvals).flatMap((turn) =>
		turn.items.flatMap((item) => (item._tag === "Tools" ? item.calls : [])),
	)
const startOf = (approvals: ReadonlyArray<Approval>) =>
	answered(approvals).find((call) => call.id === "c_start")

// SEEN in a bot's chat: Deny took the card away and toasted "Denied: nothing ran.", and the tool
// group above still said "Searched once, 2 wait for approval": for one ask, and never answered
describe("a held call, as its approval stands", () => {
	it("is one ask, counted once", () => {
		assert.strictEqual(
			toolCallSummary(answered([approval("asked")])),
			"Searched once, called 1 tool, 1 waits for approval",
		)
	})

	it("waits while its approval waits, and while it has not been read since it was asked", () => {
		assert.strictEqual(startOf([approval("asked")])?.status, "held")
		assert.strictEqual(startOf([])?.status, "held")
	})

	it("says Denied once its person said no", () => {
		const calls = answered([approval("denied")])
		assert.strictEqual(calls.find((call) => call.id === "c_start")?.status, "refused")
		assert.strictEqual(toolCallSummary(calls), "Searched once, called 1 tool, denied 1 tool call")
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(ToolCallGroup, { id: "turn", calls }), (s) => {
					s.click(HtmlLocator.role("button", { expanded: false }))
						.emitted({ _tag: "Toggled", open: true })
						.expect(Locator.text("Denied"))
						.toExist()
						.expect(Locator.text("Waits for approval"))
						.toBeAbsent()
				}),
			),
		)
	})

	it("is as the command ran once approved: done, or failed and why", () => {
		const asked = startOf([approval("asked")])
		assert.isDefined(asked)
		assert.deepStrictEqual(startOf([approval("used", "Started KIR-3's session.")]), {
			...asked,
			status: "succeeded",
			output: "Started KIR-3's session.",
		})
		assert.strictEqual(startOf([approval("failed", "No host.")])?.status, "failed")
	})

	it("did not run when its approval was let go of unanswered", () => {
		assert.strictEqual(startOf([approval("expired")])?.status, "skipped")
		assert.strictEqual(startOf([approval("withdrawn")])?.status, "skipped")
	})

	it("keeps to its own approval: another's answer is not its", () => {
		assert.strictEqual(startOf([{ ...approval("denied"), id: "approval_2" }])?.status, "held")
	})
})

describe("how many files a turn touched", () => {
	const call = (id: string, kind: "read" | "edit" | "run", target: string) => ({
		id,
		kind,
		target,
		status: "succeeded" as const,
	})

	it("counts a file edited twice once, and two of one name in two folders apart", () => {
		assert.strictEqual(
			toolCallSummary([
				call("1", "edit", "list.txt"),
				call("2", "edit", "list.txt"),
				call("3", "edit", "old/list.txt"),
			]),
			"Edited 2 files",
		)
	})

	it("counts every call that names no file, and every run of one command", () => {
		assert.strictEqual(
			toolCallSummary([
				call("1", "read", ""),
				call("2", "read", ""),
				call("3", "run", "bun test"),
				call("4", "run", "bun test"),
			]),
			"Read 2 files, ran 2 commands",
		)
	})
})
