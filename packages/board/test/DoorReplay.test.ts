import { Result } from "effect"
import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { answering, makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/Door.ts"
import type { Command } from "../src/DoorSchemas.ts"
import { fingerprintOf } from "../src/ErrorPrints.ts"
import { groupIdOf } from "../src/Errors.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// A key means one call. Sent again, a command answers without a refusal and writes nothing more, whatever
// became of the state it depended on in between (its person pressed, the issue was closed, another was
// linked): the key's dedupe comes before any check of the state. One case for each keyed command
// added since the live release 095485bf1.

const ADA = "ada@example.com"
const MAX = `agent_${"a".repeat(32)}`
const NOW = Date.UTC(2026, 11, 14, 8, 0)
const ada = (at: number) => person(ADA, at)

const world = () => {
	const sql = memory()
	const board = makeBoard(sql)
	board.people.join(ADA, "Ada", ada(1))
	board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "Be brief." }, ada(2), null)
	board.hosted.made(MAX, { agent: "host_Max", vault: "vlt", keyDigest: "k" }, 3)
	board.issues.file({ id: "i1", title: "Fix the crash" }, ada(4), "file1")
	board.issues.file({ id: "i2", title: "Another" }, ada(5), "file2")
	const door = makeDoor(board, true)
	let ids = 0
	const call: DoorCall = {
		actor: { by: MAX, kind: "agent", for: ADA, door: "mcp", at: NOW },
		link: (path) => path,
		newId: (type) => `${type}_${(ids += 1)}`,
	}
	const act = (command: Command, input: unknown, key: string) =>
		answering(() => door.act({ command, input, key }, call))
	return { sql, board, act }
}
type World = ReturnType<typeof world>

interface Case {
	readonly name: string
	/** the call, made twice under one key */
	readonly call: (made: World) => Result.Result<unknown, unknown>
	/** what changes between: what the command depended on */
	readonly change: (made: World) => void
}

const SEEN = {
	source: "api",
	release: "v1",
	name: "TypeError",
	message: "Cannot read 'id' of user",
	stack: "TypeError: x\n    at loadUser (src/users.ts:41:12)",
	text: "GET /users",
	at: NOW,
} as const
const GROUP = groupIdOf("api", fingerprintOf(SEEN))

const CASES: ReadonlyArray<Case> = [
	{
		name: "WorkOffer",
		call: ({ act }) => act("WorkOffer", { issue: "KIR-1", plan: "Find it, fix it." }, "w1"),
		// its person pressed Go ahead: the issue is the bot's now
		change: ({ board }) => {
			const [card] = board.botSuggestions.of(MAX, ada(NOW + 1))
			board.botSuggestions.answer(card?.id ?? "", "add", ada(NOW + 1))
		},
	},
	{
		name: "TaskSuggest",
		call: ({ act }) =>
			act(
				"TaskSuggest",
				{ what: "List what is due.", cron: "0 9 * * 1-5", timezone: "UTC", why: "You ask daily." },
				"s1",
			),
		// its person added the task, then dismissed another like it
		change: ({ board }) => {
			const [card] = board.botSuggestions.of(MAX, ada(NOW + 1))
			board.botSuggestions.answer(card?.id ?? "", "add", ada(NOW + 1))
		},
	},
	{
		name: "ErrorLinkIssue",
		call: ({ board, act }) => {
			board.errors.seen([SEEN])
			return act("ErrorLinkIssue", { error: GROUP, issue: "KIR-1" }, "l1")
		},
		// KIR-1 was closed and another issue linked in its place
		change: ({ board, act }) => {
			board.issues.edit(
				"i1",
				"status",
				board.issues.get("i1")?.status ?? "todo",
				"done",
				ada(NOW + 2),
				"close",
			)
			assert.isTrue(Result.isSuccess(act("ErrorLinkIssue", { error: GROUP, issue: "KIR-2" }, "l2")))
		},
	},
	{
		name: "InstructionsSet",
		call: ({ act }) => act("InstructionsSet", { text: "Answer in one line." }, "i1"),
		// its person wrote other words by hand
		change: ({ board }) => {
			board.hosted.edit(MAX, { instructions: "Other words." }, ada(NOW + 2))
		},
	},
]

describe("a command sent again under its key", () => {
	for (const each of CASES) {
		it(`${each.name}: answers without a refusal and writes nothing more, whatever became of its state`, () => {
			const made = world()
			const first = each.call(made)
			assert.isTrue(Result.isSuccess(first), `${each.name} ran the first time`)
			each.change(made)
			const lines = made.board.lastLine()
			const again = each.call(made)
			assert.isTrue(
				Result.isSuccess(again),
				`${each.name} again: ${Result.isFailure(again) ? JSON.stringify(again.failure) : ""}`,
			)
			assert.strictEqual(made.board.lastLine(), lines, `${each.name} wrote nothing more`)
		})
	}
})
