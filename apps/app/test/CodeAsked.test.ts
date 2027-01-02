import { assert, describe, it } from "vitest"
import type { CodeEvent, CodeGate } from "@kira/board/CodeFeed"
import { changesOf } from "../src/CodeChanges.ts"
import { turnsOf } from "../src/CodeRun.ts"
import { callWords, toolCallSummary } from "../src/ui/uicontext/components/ToolCallGroup.ts"

// A hosted session's tool call that has to ask, as the feed carries it and as its page says it.
// The sequences are the host's own, from a real session: a call that stopped for a yes, the
// answer, and what came of it. A call that only asked, or was denied, is never said as done.

let seq = 0
const event = (
	type: string,
	more: Partial<CodeEvent> & { readonly gate?: CodeGate } = {},
): CodeEvent => ({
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

const SAID = event("user.message", { text: "Write hello to notes.txt" })
const RUNNING = event("session.status_running")
const WRITE = event("agent.mcp_tool_use", {
	id: "sevt_w",
	toolId: "sevt_w",
	tool: "write",
	text: "/workspace/notes.txt",
	gate: "asked",
	change: {
		path: "/workspace/notes.txt",
		edits: [{ before: "", after: "hello\n" }],
		whole: true,
		cut: false,
	},
})
const RESTS = event("session.status_idle", { text: "requires_action" })
const ALLOW = event("user.tool_confirmation", { toolId: "sevt_w", gate: "allowed" })
const DENY = event("user.tool_confirmation", {
	toolId: "sevt_w",
	gate: "denied",
	text: "No files today.",
})
const AGAIN = event("session.status_running")
const WROTE = event("agent.mcp_tool_result", { toolId: "sevt_w", text: "wrote 6 bytes" })
const BLOCKED = event("agent.mcp_tool_result", {
	toolId: "sevt_w",
	text: "<harness>\n[error] Tool call blocked: …",
	isError: true,
	gate: "denied",
})
const ENDS = event("session.status_idle", { text: "end_turn" })

const ASKED = [SAID, RUNNING, WRITE, RESTS]

/** The one tool call of the one turn, the group's sentence for it, and the files changed. */
const read = (events: ReadonlyArray<CodeEvent>) => {
	const [turn] = turnsOf(events, null, undefined, "a coding session")
	const calls = turn?.items.flatMap((item) => (item._tag === "Tools" ? item.calls : [])) ?? []
	const call = calls[0]
	return {
		turn: turn?.state,
		status: call?.status,
		words: call === undefined ? "" : callWords(call),
		summary: toolCallSummary(calls),
		output: call?.output,
		files: changesOf(events).files.length,
	}
}

describe("a call that asks, on its session's page", () => {
	it("asked and not answered: it wants to, has not, and changed nothing", () => {
		assert.deepStrictEqual(read(ASKED), {
			turn: "asked",
			status: "waiting",
			words: "Wants to create",
			summary: "Asked about 1 tool call",
			output: undefined,
			files: 0,
		})
	})

	it("allowed: it runs, then it did", () => {
		const going = read([...ASKED, ALLOW, AGAIN])
		assert.deepStrictEqual(
			[going.turn, going.status, going.words, going.files],
			["running", "running", "Creating", 1],
		)
		const done = read([...ASKED, ALLOW, AGAIN, WROTE, ENDS])
		assert.deepStrictEqual(
			[done.turn, done.status, done.words, done.summary, done.files],
			["done", "succeeded", "Created", "Created 1 file", 1],
		)
	})

	it("allowed with its person's words: it is said by what ran, and that it was changed", () => {
		const [turn] = turnsOf(
			[
				SAID,
				RUNNING,
				event("agent.mcp_tool_use", {
					id: "sevt_m",
					toolId: "sevt_m",
					tool: "send_email",
					text: '{"body":"Hi"}',
					gate: "asked",
				}),
				RESTS,
				event("user.tool_confirmation", {
					toolId: "sevt_m",
					gate: "allowed",
					text: '{"body":"Hello"}',
				}),
				AGAIN,
				event("agent.mcp_tool_result", { toolId: "sevt_m", text: "Sent" }),
				ENDS,
			],
			null,
		)
		const calls = turn?.items.flatMap((item) => (item._tag === "Tools" ? item.calls : []))
		assert.deepStrictEqual(
			calls?.map(({ target, note }) => [target, note]),
			[['{"body":"Hello"}', "Changed before it was sent"]],
		)
	})

	it("denied: said as denied with the reason, at once and after the host's result; not a failure, not a change", () => {
		// the no is in, the host's result not yet: no spinner on a file being created
		const told = read([...ASKED, DENY, AGAIN])
		assert.deepStrictEqual(
			[told.status, told.words, told.output, told.files],
			["refused", "Denied: create", "No files today.", 0],
		)
		const settled = read([...ASKED, DENY, AGAIN, BLOCKED, ENDS])
		assert.deepStrictEqual(settled, {
			turn: "done",
			status: "refused",
			words: "Denied: create",
			summary: "Denied 1 tool call",
			output: "No files today.",
			files: 0,
		})
	})

	it("denied with no reason given says only that", () => {
		const bare = read([...ASKED, { ...DENY, text: "" }, AGAIN, BLOCKED, ENDS])
		assert.deepStrictEqual([bare.status, bare.output], ["refused", undefined])
	})

	it("never answered, and its turn was stopped: asked about, never run, and the turn says no yes came", () => {
		const left = read([...ASKED, event("user.interrupt"), ENDS])
		assert.deepStrictEqual(
			[left.turn, left.status, left.words, left.summary, left.files],
			["unanswered", "skipped", "Asked to create", "Asked about 1 tool call", 0],
		)
	})

	it("a call that never asked reads as it always did", () => {
		const plain = { ...WRITE, type: "agent.tool_use", gate: undefined }
		const result = { ...WROTE, type: "agent.tool_result" }
		const going = read([SAID, RUNNING, plain])
		assert.deepStrictEqual([going.status, going.words, going.files], ["running", "Creating", 1])
		const done = read([SAID, RUNNING, plain, result, ENDS])
		assert.deepStrictEqual(
			[done.status, done.summary, done.files],
			["succeeded", "Created 1 file", 1],
		)
		const failed = read([SAID, RUNNING, plain, { ...result, isError: true }, ENDS])
		assert.deepStrictEqual(
			[failed.status, failed.summary, failed.files],
			["failed", "Created 1 file", 0],
		)
	})

	it("counts what ran beside what was denied", () => {
		assert.strictEqual(
			toolCallSummary([
				{ id: "a", kind: "run", target: "ls", status: "succeeded" },
				{ id: "b", kind: "create", target: "x", status: "refused" },
			]),
			"Ran 1 command, denied 1 tool call",
		)
	})
})
