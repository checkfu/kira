import { Result } from "effect"
import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { answering, makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/Door.ts"
import { fingerprintOf } from "../src/ErrorPrints.ts"
import { groupIdOf } from "../src/Errors.ts"
import type { Seen } from "../src/Errors.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// What an agent reads of an error group: how it stands and how many times it was seen in each
// release. A fix is judged by it, so it must say which release has no count.

const ADA = "ada@example.com"
const CLAUDE = `agent_${"c".repeat(32)}`
const T0 = 1_800_000_000_000

const seen = (more: Partial<Seen> = {}): Seen => ({
	source: "api",
	release: "v1",
	name: "TypeError",
	message: "Cannot read 'id' of user",
	stack: "TypeError: x\n    at loadUser (src/users.ts:41:12)",
	text: "GET /users",
	at: T0,
	...more,
})

const setUp = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.bots.connect(CLAUDE, "Claude", person(ADA, 2))
	let made = 0
	const call: DoorCall = {
		actor: { by: CLAUDE, kind: "agent", for: ADA, door: "mcp", at: T0 + 1000 },
		link: (path) => `https://app.example${path}`,
		newId: (type) => `${type}_${(made += 1)}`,
	}
	return { board, call, ...makeDoor(board) }
}

describe("an error group, through the door", () => {
	it("is linked to an issue filed for it, and keeps one open issue", () => {
		const { board, call, act, get } = setUp()
		board.errors.seen([seen()])
		const id = groupIdOf("api", fingerprintOf(seen()))
		const filed = act(
			{ command: "IssueFile", input: { title: "Error: Cannot read id" }, key: "f1" },
			call,
		)
		const key = filed.issue?.key ?? ""
		const linked = act(
			{ command: "ErrorLinkIssue", input: { error: id, issue: key }, key: "l1" },
			call,
		)
		assert.include(linked.done ?? "", "Linked an error to")
		assert.strictEqual(get({ error: id }, call).error?.issue, key)
		// the same issue again says nothing new; another while this one is open is refused
		const other = act({ command: "IssueFile", input: { title: "Another" }, key: "f2" }, call)
		const result = answering(() =>
			act(
				{
					command: "ErrorLinkIssue",
					input: { error: id, issue: other.issue?.key ?? "" },
					key: "l2",
				},
				call,
			),
		)
		assert.isTrue(Result.isFailure(result))
		assert.strictEqual(Result.isFailure(result) ? result.failure.refused : "", "IdTaken")
		const missing = answering(() =>
			act({ command: "ErrorLinkIssue", input: { error: "err_none", issue: key }, key: "l3" }, call),
		)
		assert.strictEqual(Result.isFailure(missing) ? missing.failure.refused : "", "NotFound")
	})

	it("says how it stands and how often each release saw it, the latest release first", () => {
		const { board, call, get } = setUp()
		board.errors.seen([seen(), seen({ at: T0 + 10 })])
		board.errors.seen([seen({ release: "v2", at: T0 + 3_600_000 })])
		const id = groupIdOf("api", fingerprintOf(seen()))
		const read = get({ error: id }, call).error
		assert.deepStrictEqual(
			read?.releases.map((each) => [each.release, each.count]),
			[
				["v2", 1],
				["v1", 2],
			],
		)
		assert.deepStrictEqual(
			[read?.state, read?.source, read?.firstRelease, read?.lastRelease, read?.issue],
			["open", "api", "v1", "v2", null],
		)
		// the title is the program's own words: read as data
		assert.isTrue(read?.outside)
		assert.strictEqual(read?.url, "https://app.example/errors")
	})

	it("is not found for an id that is no group", () => {
		const { call, get } = setUp()
		const result = answering(() => get({ error: "err_nothing" }, call))
		assert.isTrue(Result.isFailure(result))
		assert.strictEqual(Result.isFailure(result) ? result.failure.refused : "", "NotFound")
	})
})
