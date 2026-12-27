import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// Pins: a message pinned to its channel, by anyone in it, so a channel keeps what matters in view.
// Pinning and unpinning are lines of history and are undone like any change; a direct
// conversation's pins are its people's.

const ADA = "ada@example.com"
const BEA = "bea@example.com"
const CAL = "cal@example.com"
const ada = (at = 10) => person(ADA, at)

const setUp = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", ada(1))
	for (const [email, name] of [
		[BEA, "Bea"],
		[CAL, "Cal"],
	] as const) {
		board.people.invite(email, ada(1))
		board.people.join(email, name, person(email, 1))
	}
	board.channels.create({ id: "c1", title: "general" }, ada(2), "c1")
	for (const [id, body] of [
		["m1", "Release is Friday"],
		["m2", "Lunch?"],
		["m3", "Notes from the call"],
	] as const) {
		board.messages.post({ id, homeType: "channel", home: "c1", body }, ada(3), id)
	}
	return board
}

const tagOf = (work: () => void) => {
	try {
		work()
		return "ran"
	} catch (error) {
		return isRefused(error) ? error.tag : String(error)
	}
}

describe("pins", () => {
	it("are set by anyone in the channel, listed newest first, and taken off by anyone", () => {
		const board = setUp()
		board.pins.set("m1", true, person(BEA, 20), "p1")
		board.pins.set("m3", true, ada(21), "p3")
		assert.deepStrictEqual(
			board.pins.list("c1", ADA).map((pin) => [pin.message, pin.by]),
			[
				["m3", ADA],
				["m1", BEA],
			],
		)
		// pinning again changes nothing; anyone unpins
		board.pins.set("m1", true, ada(22), "p1b")
		assert.strictEqual(board.pins.list("c1", ADA).length, 2)
		assert.strictEqual(board.pins.pinnedAmong(["m1"]).get("m1"), BEA)
		board.pins.set("m1", false, person(CAL, 23), "u1")
		assert.deepStrictEqual(
			board.pins.list("c1", ADA).map((pin) => pin.message),
			["m3"],
		)
		// pinned again, it is the same pin brought back
		board.pins.set("m1", true, ada(24), "p1c")
		assert.deepStrictEqual(
			board.pins.list("c1", ADA).map((pin) => pin.message),
			["m1", "m3"],
		)
		assert.strictEqual(board.pins.list("c1", BEA)[0]?.by, ADA)
		assert.strictEqual(board.pins.pinnedAmong(["m1"]).get("m1"), ADA)
		assert.strictEqual(board.history("pin", "pin_m1").length, 3)
	})

	it("each leave a line of history, and an undo takes the pin off, or puts it back", () => {
		const board = setUp()
		board.pins.set("m2", true, ada(20), "p2")
		const line = board.history("pin", "pin_m2").at(-1)
		assert.isDefined(line)
		board.undo(line?.seq ?? 0, ada(21), "undo-pin")
		assert.deepStrictEqual(board.pins.list("c1", ADA), [])
		board.pins.set("m2", true, person(BEA, 22), "p2b")
		board.pins.set("m2", false, ada(23), "u2")
		const unpinned = board.history("pin", "pin_m2").at(-1)
		board.undo(unpinned?.seq ?? 0, ada(24), "undo-unpin")
		assert.deepStrictEqual(
			board.pins.list("c1", ADA).map((pin) => [pin.message, pin.by, pin.at]),
			[["m2", ADA, 24]],
		)
	})

	it("hold only a message that stands, and at most fifty in a channel", () => {
		const board = setUp()
		board.messages.edit("m2", "archived", false, true, ada(30), "arch")
		assert.strictEqual(
			tagOf(() => board.pins.set("m2", true, ada(31), "pa")),
			"NotAllowedHere",
		)
		assert.strictEqual(
			tagOf(() => board.pins.set("nope", true, ada(31), "pn")),
			"NotFound",
		)
		for (let n = 0; n < 50; n += 1) {
			const id = `x${n}`
			board.messages.post(
				{ id, homeType: "channel", home: "c1", body: `Word ${n}` },
				ada(40 + n),
				id,
			)
		}
		for (let n = 0; n < 50; n += 1) {
			board.pins.set(`x${n}`, true, ada(100 + n), `px${n}`)
		}
		board.messages.post(
			{ id: "late", homeType: "channel", home: "c1", body: "One more" },
			ada(200),
			"late",
		)
		assert.strictEqual(
			tagOf(() => board.pins.set("late", true, ada(201), "pl")),
			"NotAllowedHere",
		)
	})

	it("of a direct conversation are its people's: others neither pin nor read them", () => {
		const board = setUp()
		board.channels.start({ id: "d1", with: [BEA] }, ada(50), "d1")
		board.messages.post(
			{ id: "dm1", homeType: "channel", home: "d1", body: "Secret plan" },
			ada(51),
			"dm1",
		)
		board.pins.set("dm1", true, person(BEA, 52), "pd")
		assert.deepStrictEqual(
			board.pins.list("d1", ADA).map((pin) => pin.message),
			["dm1"],
		)
		assert.strictEqual(
			tagOf(() => board.pins.list("d1", CAL)),
			"NotFound",
		)
		assert.strictEqual(
			tagOf(() => board.pins.set("dm1", false, person(CAL, 53), "ud")),
			"NotFound",
		)
		// and its history lines are held back from Cal, and shown to its people
		const seen = (reader: string) =>
			board
				.changesSince(undefined, 500, reader)
				.flatMap((line) => (line.record === "pin_dm1" ? [line.field] : []))
		assert.deepStrictEqual(seen(CAL), [])
		assert.isAbove(seen(BEA).length, 0)
	})

	it("says who pinned each message that is pinned, and nothing of one that is not", () => {
		const board = setUp()
		board.pins.set("m1", true, person(BEA, 10), "p1")
		board.pins.set("m3", true, person(CAL, 11), "p2")
		assert.deepStrictEqual(
			[...board.pins.pinnedAmong(["m1", "m2", "m3"])].toSorted(([a], [b]) => a.localeCompare(b)),
			[
				["m1", BEA],
				["m3", CAL],
			],
		)
		board.pins.set("m1", false, person(CAL, 12), "p3")
		assert.deepStrictEqual([...board.pins.pinnedAmong(["m1", "m2", "m3"])], [["m3", CAL]])
	})
})
