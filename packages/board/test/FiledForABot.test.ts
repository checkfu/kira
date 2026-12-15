import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// KIR-633: an issue can be given to a bot as it is filed, in the one step that files it.

const BEA = "bea@example.com"
const REX = `agent_${"e".repeat(32)}`
const GONE = `agent_${"d".repeat(32)}`

const seeded = () => {
	const board = makeBoard(memory())
	board.people.join(BEA, "Bea", person(BEA, 1))
	board.bots.connect(REX, "Rex", person(BEA, 2))
	board.bots.connect(GONE, "Old", person(BEA, 2))
	board.bots.disconnect(GONE, person(BEA, 3))
	return board
}

describe("an issue filed for a bot", () => {
	it("is the bot's to do and its filer's to answer for, as one handed over later is", () => {
		const board = seeded()
		const filed = board.issues.file({ id: "i1", title: "Sort", delegate: REX }, person(BEA, 4), "k")
		assert.deepStrictEqual([filed.delegate, filed.assignee], [REX, BEA])
		board.issues.file({ id: "i2", title: "Sort" }, person(BEA, 5), "k2")
		const later = board.issues.edit("i2", "delegate", null, REX, person(BEA, 6), "d2")
		assert.deepStrictEqual([later.delegate, later.assignee], [REX, BEA])
	})

	it("is filed and handed over once, however often it is sent", () => {
		const board = seeded()
		const file = () =>
			board.issues.file({ id: "i1", title: "Sort", delegate: REX }, person(BEA, 4), "k")
		file()
		board.issues.edit("i1", "delegate", REX, null, person(BEA, 5), "off")
		// sent again: the bot taken off since stays off
		assert.strictEqual(file().delegate, null)
		assert.lengthOf(board.issues.list({}, { take: 10 }).entries, 1)
	})

	it("starts no second session when it is sent again after the first one ended", () => {
		const board = seeded()
		const MAX = `agent_${"a".repeat(32)}`
		board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, person(BEA, 3), null)
		board.hosted.made(MAX, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 3)
		board.projects.create({ id: "p1", title: "Web" }, person(BEA, 3), "p")
		board.projects.edit("p1", "repo", null, "https://github.com/acme/web", person(BEA, 3), "r")
		const file = (at: number) =>
			board.issues.file(
				{ id: "i1", title: "Sort", project: "p1", delegate: MAX },
				person(BEA, at),
				"k",
			)
		const sessions = () => board.code.list(BEA, {}, { take: 10 }).entries.map((each) => each.id)
		file(4)
		const [first = ""] = sessions()
		assert.lengthOf(sessions(), 1)
		board.code.attach(first, "run_1", person(BEA, 5), "run")
		board.code.finished(first, 5, "finished")
		// over with no pull request: the bot no longer has the issue
		assert.strictEqual(board.issues.get("i1")?.delegate, null)
		file(7)
		assert.deepStrictEqual(sessions(), [first])
	})

	it("is not filed at all for a bot that is not connected", () => {
		const board = seeded()
		const refused = () => {
			try {
				board.issues.file({ id: "i1", title: "Sort", delegate: GONE }, person(BEA, 4), "k")
				return false
			} catch (error) {
				return isRefused(error)
			}
		}
		assert.isTrue(refused())
		assert.lengthOf(board.issues.list({}, { take: 10 }).entries, 0)
	})
})
