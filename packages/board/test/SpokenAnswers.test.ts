import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { makeDoor } from "../src/Door.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// Which held commands a person may answer by voice, in a call with their bot: the server says so,
// and holds to it when the answer comes. Everything else is answered on the screen.

const ADA = "ada@example.com"
const BOB = "bob@example.com"
const MAX = `agent_${"a".repeat(32)}`
const T0 = Date.UTC(2026, 11, 15, 8, 0)

const setUp = (command = "IssueArchive", trusted = true) => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.people.invite(BOB, person(ADA, 1))
	board.people.join(BOB, "Bob", person(BOB, 1))
	board.bots.connect(MAX, "Max", person(ADA, 2), { trusted })
	board.approvals.ask(
		{
			id: "appr",
			bot: MAX,
			for: ADA,
			day: "2026-12-15",
			why: "It is a big change.",
			held: { command, input: '{"id":"none"}', key: "k" },
			shown: `${command}\nissue: KIR-1`,
		},
		T0,
	)
	const door = makeDoor(board)
	const refused = (who: string, at: number) => {
		try {
			door.answer("appr", false, person(who, at), { spoken: true })
			return null
		} catch (error) {
			return isRefused(error) ? error.tag : "not a refusal"
		}
	}
	const aloud = (who: string, at: number) =>
		door.inbox(person(who, at)).map((approval) => approval.aloud === true)
	return { board, door, refused, aloud, state: () => board.approvals.get("appr")?.state }
}

describe("an approval answered by voice", () => {
	it("is taken from the person it is for, and from nobody else", () => {
		const { aloud, refused, state } = setUp()
		assert.deepStrictEqual([aloud(ADA, T0 + 1), aloud(BOB, T0 + 1)], [[true], [false]])
		assert.strictEqual(refused(BOB, T0 + 1), "NotAllowedHere")
		assert.strictEqual(state(), "asked")
		assert.isNull(refused(ADA, T0 + 2))
		assert.strictEqual(state(), "denied")
	})

	it("is refused for what is its person's own, a batch, a public link and a new command", () => {
		for (const command of [
			"CodeStart",
			"CodeSay",
			"CodeRun",
			"InstructionsSet",
			"SelfSet",
			"TaskAdd",
			"TaskChange",
			"WatchAdd",
			"MachineRun",
			"automation_step",
			"act_many",
			"DesignShare",
			"SomethingNew",
		]) {
			const { aloud, refused, state } = setUp(command)
			assert.deepStrictEqual(aloud(ADA, T0 + 1), [false], command)
			assert.strictEqual(refused(ADA, T0 + 1), "NotAllowedHere", command)
			assert.strictEqual(state(), "asked", command)
		}
	})

	it("is refused while the bot is marked, also when it was marked as it asked or since", () => {
		const untrusted = setUp("IssueArchive", false)
		assert.deepStrictEqual(untrusted.aloud(ADA, T0 + 1), [false])
		assert.strictEqual(untrusted.refused(ADA, T0 + 1), "NotAllowedHere")
		const since = setUp()
		assert.deepStrictEqual(since.aloud(ADA, T0 + 1), [true])
		since.board.bots.mark(MAX, T0 + 2, "It read a page.")
		assert.strictEqual(since.refused(ADA, T0 + 3), "NotAllowedHere")
		// a new day's session is not marked: what was asked in the marked one still is
		const nextDay = T0 + 20 * 60 * 60 * 1000
		assert.deepStrictEqual(since.aloud(ADA, nextDay), [false])
		// on the screen it is answered as ever
		assert.strictEqual(since.door.answer("appr", false, person(ADA, T0 + 4)).state, "denied")
	})
})
