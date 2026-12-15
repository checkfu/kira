import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/DoorSchemas.ts"
import type { FoundTool } from "../src/Connections.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// A trusted bot that holds a reading connection writes as outside (what the connection returns is
// outside words): only a label. It files, comments and edits for its person, and nothing is held,
// sent to triage or asked about because of the mark: those go by an untrusted bot, which this is not.

const ADA = "ada@example.com"
const MAX = `agent_${"a".repeat(32)}`
const SERVER = "https://tools.example.com/mcp"
const READ: FoundTool = { name: "search", description: "Finds pages.", readOnly: true }

describe("a trusted bot that holds a reading connection", () => {
	it("files an issue, comments and edits for its person, with nothing held, sent to triage or asked", () => {
		const board = makeBoard(memory())
		board.people.join(ADA, "Ada", person(ADA, 1))
		board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, person(ADA, 2), null)
		board.hosted.made(MAX, { agent: "agent_host_1", vault: "vlt_1", keyDigest: "d1" }, 3)
		board.bots.set(MAX, "trusted", true, person(ADA, 4))
		board.connections.start({ id: "c1", owner: MAX, server: SERVER }, person(ADA, 10), "k-start")
		board.connections.checked("c1", { attempt: 1, ok: true, tools: [READ] }, 11)
		board.connections.confirm(
			"c1",
			board.connections.get("c1")?.foundDigest ?? "",
			["search"],
			person(ADA, 12),
			"k-confirm",
		)
		const actor = board.bots.admit(ADA, MAX, "mcp", 20)
		// it writes marked as from outside, and is not untrusted
		assert.deepStrictEqual([actor.outside, actor.untrusted], [true, undefined])
		let ids = 0
		const call: DoorCall = {
			actor,
			link: (path) => path,
			newId: (type) => `${type}_01door${(ids += 1)}`,
		}
		const door = makeDoor(board)
		const filed = door.act(
			{ command: "IssueFile", input: { title: "Look into the invoices" }, key: "f1" },
			call,
		)
		assert.notInclude(filed.done, "held")
		const issue = board.issues.byNumber(1)
		// not in triage, not waiting on a yes: an issue like any its person files
		board.issues.file(
			{ id: "mine", title: "Filed by Ada", status: undefined },
			person(ADA, 21),
			"mine",
		)
		assert.notStrictEqual(issue?.status, "triage")
		assert.strictEqual(issue?.status, board.issues.byNumber(2)?.status)
		door.act({ command: "MessagePost", input: { issue: "KIR-1", body: "On it." }, key: "m1" }, call)
		door.act(
			{ command: "IssueSetStatus", input: { issue: "KIR-1", status: "in_progress" }, key: "s1" },
			call,
		)
		door.act(
			{ command: "IssueRename", input: { issue: "KIR-1", title: "Sort the invoices" }, key: "r1" },
			call,
		)
		const after = board.issues.byNumber(1)
		assert.deepStrictEqual([after?.status, after?.title], ["in_progress", "Sort the invoices"])
		// nothing waits for a yes, and nothing was told to its person as a hold
		assert.deepStrictEqual(board.approvals.open(21), [])
	})
})
