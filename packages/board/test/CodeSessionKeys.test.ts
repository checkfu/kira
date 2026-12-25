import { Result } from "effect"
import { assert, describe, it } from "vitest"
import { backup } from "../src/Backup.ts"
import { makeBoard } from "../src/Board.ts"
import { answering, makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/Door.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// kira's tools in a session on a person's machine: given as its person starts it, a key of its own
// that reads kira and comments, and opens nothing once the session has ended.

const ADA = "ada@example.com"
const MINI = `machine_${"a".repeat(32)}`
const BOT = `agent_${"b".repeat(32)}`
const LATER = `agent_${"e".repeat(32)}`
const ada = (at: number) => person(ADA, at)

const started = (tools: boolean) => {
	const sql = memory()
	const board = makeBoard(sql)
	board.people.join(ADA, "Ada", ada(1))
	board.machines.connect({ id: MINI, name: "Studio" }, ada(2))
	board.machines.saidAcp(MINI, true)
	board.issues.file({ id: "t", title: "Ship" }, ada(3), "f1")
	board.code.start(
		{
			id: "s1",
			title: "Fix login",
			machine: MINI,
			harness: "acp",
			...(tools ? { tools: true } : {}),
		},
		ada(4),
		"k1",
	)
	return { sql, board }
}
const refusedAs = (work: () => void) => {
	try {
		work()
		return "done"
	} catch (error) {
		return isRefused(error) ? error.tag : String(error)
	}
}
const tagOf = (work: () => void) => {
	const result = answering(work)
	return Result.isFailure(result) ? result.failure.refused : "answered"
}

describe("kira's tools in a session on a machine", () => {
	it("are given by its person alone, and never by an agent", () => {
		const { board } = started(false)
		const asked = { title: "More", machine: MINI, harness: "acp", tools: true } as const
		assert.strictEqual(
			refusedAs(() =>
				board.code.start({ ...asked, id: "s2" }, { ...ada(5), kind: "agent", by: BOT }, "k2"),
			),
			"PeopleOnly",
		)
		board.code.start({ ...asked, id: "s4" }, ada(5), "k4")
		assert.isTrue(board.codeKeys.given("s4"))
		assert.isFalse(board.codeKeys.given("s1"))
	})

	it("leave a browser there to its person as well", () => {
		const { board } = started(false)
		const asked = { title: "More", machine: MINI, harness: "acp", browser: true } as const
		assert.strictEqual(
			refusedAs(() =>
				board.code.start({ ...asked, id: "s2" }, { ...ada(5), kind: "agent", by: BOT }, "k2"),
			),
			"PeopleOnly",
		)
		board.code.start({ ...asked, id: "s4" }, ada(5), "k4")
		assert.isTrue(board.code.givenBrowser("s4"))
		assert.isFalse(board.code.givenBrowser("s1"))
	})

	it("is a key only for a session given them", () => {
		const { board } = started(false)
		assert.strictEqual(
			refusedAs(() => board.codeKeys.keyed("s1", MINI, { digest: "d1", bot: BOT }, 5)),
			"NotFound",
		)
		assert.isUndefined(board.codeKeys.byKey("d1"))
	})

	it("reads kira and comments as its machine's bot, read only, and changes nothing else", () => {
		const { board, sql } = started(true)
		board.codeKeys.keyed("s1", MINI, { digest: "d1", bot: BOT }, 5)
		assert.deepStrictEqual(board.codeKeys.byKey("d1"), { bot: BOT, person: ADA, session: "s1" })
		assert.isTrue(board.bots.signedIn(ADA, BOT))
		const bot = board.bots.get(BOT)
		assert.deepStrictEqual([bot?.client, bot?.owner, bot?.mayWrite], ["Code on Studio", ADA, false])
		const { act, search } = makeDoor(board, false)
		let ids = 0
		const call: DoorCall = {
			actor: board.bots.admit(ADA, BOT, "mcp", 6),
			link: (path) => `https://app.example${path}`,
			newId: (type) => `${type}_${(ids += 1)}`,
		}
		assert.strictEqual(search({}, call).issues.length, 1)
		assert.strictEqual(
			tagOf(() =>
				act({ command: "MessagePost", input: { issue: "KIR-1", body: "Found it." } }, call),
			),
			"answered",
		)
		assert.strictEqual(
			tagOf(() =>
				act({ command: "IssueSetStatus", input: { issue: "KIR-1", status: "done" } }, call),
			),
			"ReadOnlyAgent",
		)
		// a second session on the machine is the same bot; a key asked again replaces the one before
		board.code.start(
			{ id: "s2", title: "More", machine: MINI, harness: "acp", tools: true },
			ada(7),
			"k2",
		)
		board.codeKeys.keyed("s2", MINI, { digest: "d2", bot: LATER }, 8)
		board.codeKeys.keyed("s1", MINI, { digest: "d3", bot: LATER }, 8)
		assert.deepStrictEqual(board.codeKeys.byKey("d2"), { bot: BOT, person: ADA, session: "s2" })
		assert.isUndefined(board.codeKeys.byKey("d1"))
		assert.deepStrictEqual(board.codeKeys.byKey("d3"), { bot: BOT, person: ADA, session: "s1" })
		// and no backup holds a key's digest
		assert.isTrue(backup(sql).tables["code_sessions"]?.every((row) => !("key_digest" in row)))
	})

	it("opens nothing once the session has ended, nor once it is archived", () => {
		const { board } = started(true)
		board.codeKeys.keyed("s1", MINI, { digest: "d1", bot: BOT }, 5)
		board.code.told("s1", "ended", ada(6), 6)
		assert.isUndefined(board.codeKeys.byKey("d1"))
		assert.strictEqual(
			refusedAs(() => board.codeKeys.keyed("s1", MINI, { digest: "d2", bot: BOT }, 7)),
			"NotFound",
		)
		const other = started(true).board
		other.codeKeys.keyed("s1", MINI, { digest: "d1", bot: BOT }, 5)
		other.code.edit("s1", "archived", false, true, ada(6), "a1")
		assert.isUndefined(other.codeKeys.byKey("d1"))
	})

	it("opens nothing once its person disconnected the machine's bot, until a new session asks again", () => {
		const { board } = started(true)
		board.codeKeys.keyed("s1", MINI, { digest: "d1", bot: BOT }, 5)
		board.bots.disconnect(BOT, ada(6))
		assert.isFalse(board.bots.signedIn(ADA, BOT))
		board.code.start(
			{ id: "s2", title: "More", machine: MINI, harness: "acp", tools: true },
			ada(7),
			"k2",
		)
		board.codeKeys.keyed("s2", MINI, { digest: "d2", bot: LATER }, 8)
		assert.deepStrictEqual(board.codeKeys.byKey("d2"), { bot: LATER, person: ADA, session: "s2" })
		// the session that held a key to the bot its person ended holds none to the new one
		assert.isUndefined(board.codeKeys.byKey("d1"))
	})
})
