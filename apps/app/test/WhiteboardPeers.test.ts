import { SAID_LIMIT } from "@kira/board/LiveLine"
import { assert, describe, it } from "vitest"
import { followed, heard, NOWHERE, sayingOf } from "../src/whiteboard/Peers.ts"
import type { Other } from "../src/whiteboard/Peers.ts"

// The others on a whiteboard: what they have picked, their laser's line, and seeing the board as
// one of them does. Said between the pages and never kept.

const ADA = "ada@example.com"
const view = { x: 0, y: 0, w: 800, h: 600 }

const say = (others: ReadonlyArray<Other>, x: number, laser: boolean) =>
	heard(others, { from: ADA, tab: 1, at: sayingOf({ at: { x, y: 5 }, laser, view }, ["n1"]) })

describe("what a page says of itself", () => {
	it("fits one message however much is picked", () => {
		const picked = Array.from({ length: 90 }, (_, at) => `s1234abcd-${at}`)
		const said = sayingOf({ at: { x: -12_345.5, y: 12_345.5 }, laser: true, view }, picked)
		assert.isAtMost(JSON.stringify({ at: said }).length, SAID_LIMIT)
		assert.isAbove(said.picked?.length ?? 0, 5)
	})

	it("is heard by the others, the line of a laser growing until it is let go", () => {
		const drawn = say(say([], 1, true), 2, true)
		assert.deepEqual(drawn[0]?.laser, {
			held: true,
			points: [
				[1, 5],
				[2, 5],
			],
		})
		assert.deepEqual(drawn[0]?.picked, ["n1"])
		const gone = say(drawn, 3, false)
		assert.deepEqual(gone[0]?.laser, {
			held: false,
			points: [
				[1, 5],
				[2, 5],
			],
		})
		// the next line starts anew
		assert.deepEqual(say(gone, 9, true)[0]?.laser, { held: true, points: [[9, 5]] })
	})

	it("is read from an older page, and by one", () => {
		assert.deepEqual(heard([], { from: ADA, tab: 1, at: { x: 3, y: 4 } })[0]?.at, { x: 3, y: 4 })
		assert.deepEqual(followed(heard([], { from: ADA, tab: 1, at: { x: 3, y: 4 } }), ADA), {
			x: 3,
			y: 4,
		})
		assert.lengthOf(heard([], { from: ADA, tab: 1, at: { anchor: 3 } }), 0)
		// off the board a page still says what it shows and has picked
		const off = heard([], { from: ADA, tab: 1, at: sayingOf({ ...NOWHERE, view }, ["n1"]) })
		assert.isNull(off[0]?.at)
		assert.deepEqual(followed(off, ADA), { x: 400, y: 300, w: 800, h: 600 })
	})
})
