import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { LEFT_RESTS } from "../src/People.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// What the bots of somebody who left could sign in to: kept 30 days, as people are removed by
// mistake, then deleted; at once when an admin asks.

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const CY = "cy@example.com"
const MAX = `agent_${"a".repeat(32)}`
const REX = `agent_${"b".repeat(32)}`
const LEFT = 1000

/** Ben's bots Max, live, and Rex, retired, each made on the host; Max holds a connection. Ben has left. */
const benLeft = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	for (const [email, name] of [
		[BEN, "Ben"],
		[CY, "Cy"],
	] as const) {
		board.people.invite(email, person(ADA, 1))
		board.people.join(email, name, person(email, 1))
	}
	for (const [id, name] of [
		[MAX, "Max"],
		[REX, "Rex"],
	] as const) {
		board.hosted.make({ id, name, emoji: "🦊", instructions: "" }, person(BEN, 2), null)
		board.hosted.made(id, { agent: `at_${name}`, vault: `vlt_${name}`, keyDigest: name }, 3)
	}
	board.connections.start(
		{ id: "c1", owner: MAX, server: "https://tools.example.com/mcp" },
		person(BEN, 4),
		"k-c1",
	)
	board.disconnectBot(REX, person(BEN, 5))
	board.removePerson(BEN, person(ADA, LEFT), "gone")
	return board
}

const refusedAs = (work: () => void): string => {
	try {
		work()
		return "not refused"
	} catch (error) {
		return isRefused(error) ? error.tag : String(error)
	}
}

const held = (board: ReturnType<typeof benLeft>) => ({
	connection: board.connections.get("c1")?.state,
	vaults: [MAX, REX].flatMap((bot) => board.hosted.onHost(bot)?.vault ?? []),
	dropping: board.hosted.vaultsGone(5),
	until: board.people.everyone(LEFT).find(({ email }) => email === BEN)?.signInsUntil,
})
const GONE = {
	connection: "disconnected",
	vaults: [],
	dropping: ["vlt_Max", "vlt_Rex"],
	until: undefined,
} as const

describe("what the bots of somebody who left could sign in to", () => {
	it("is kept until 30 days after they left, then deleted, and said until when", () => {
		const board = benLeft()
		board.signInsLeft(LEFT + LEFT_RESTS - 1)
		assert.deepStrictEqual(held(board), {
			connection: "checking",
			vaults: ["vlt_Max", "vlt_Rex"],
			dropping: [],
			until: LEFT + LEFT_RESTS,
		})
		board.signInsLeft(LEFT + LEFT_RESTS)
		assert.deepStrictEqual(held(board), GONE)
		// looked at again, it does nothing more
		const line = board.lastLine()
		board.signInsLeft(LEFT + LEFT_RESTS + 1)
		assert.strictEqual(board.lastLine(), line)
	})

	it("is kept for one who is back by then", () => {
		const board = benLeft()
		board.people.invite(BEN, person(ADA, LEFT + 1))
		board.people.join(BEN, "Ben", person(BEN, LEFT + 2))
		board.signInsLeft(LEFT + LEFT_RESTS)
		assert.deepStrictEqual(board.hosted.vaultsGone(5), [])
		assert.strictEqual(board.hosted.onHost(REX)?.vault, "vlt_Rex")
	})

	it("is deleted at once when an admin asks, and by nobody else, nor of somebody still here", () => {
		const board = benLeft()
		assert.strictEqual(
			refusedAs(() => board.endSignIns(BEN, person(CY, LEFT + 1))),
			"NotYours",
		)
		assert.strictEqual(
			refusedAs(() => board.endSignIns(CY, person(ADA, LEFT + 1))),
			"NotAllowedHere",
		)
		assert.deepStrictEqual(board.hosted.vaultsGone(5), [])
		board.endSignIns(BEN, person(ADA, LEFT + 1))
		assert.deepStrictEqual(held(board), GONE)
	})

	it("has a retired bot made again for one who comes back later and brings it back", () => {
		const board = benLeft()
		board.signInsLeft(LEFT + LEFT_RESTS)
		board.people.invite(BEN, person(ADA, LEFT + LEFT_RESTS + 1))
		board.people.join(BEN, "Ben", person(BEN, LEFT + LEFT_RESTS + 2))
		board.restoreBot(REX, person(BEN, LEFT + LEFT_RESTS + 3))
		assert.deepStrictEqual(
			board.hosted.work().map(({ bot, vault }) => [bot.id, vault]),
			[[REX, null]],
		)
	})
})
