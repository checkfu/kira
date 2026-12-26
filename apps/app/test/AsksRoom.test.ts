import { assert, describe, it } from "vitest"
import { heldAt } from "../src/AsksRoom.ts"

// Where the room is scrolled to as a card comes or goes: the card under a person's thumb stays there.

const ROOM = 495

describe("the room what waits for a person stands in", () => {
	it("starts the first card from its top, however long it is", () => {
		assert.strictEqual(
			heldAt({ cards: 0, fromEnd: 0 }, { scrollHeight: 720, clientHeight: ROOM, over: 0 }, null),
			0,
		)
	})

	it("keeps the answers a person is at in their place as another comes above", () => {
		const at = heldAt(
			{ cards: 1, fromEnd: 0 },
			{ scrollHeight: 983, clientHeight: ROOM, over: 0 },
			null,
		)
		assert.strictEqual(at + ROOM, 983)
	})

	it("keeps the lines a person is reading in their place, short of the answers", () => {
		// one long card, read from its top: 225 of it lie below
		const at = heldAt(
			{ cards: 1, fromEnd: 225 },
			{ scrollHeight: 983, clientHeight: ROOM, over: 0 },
			null,
		)
		assert.strictEqual(at, 263)
	})

	it("starts a card too tall for it from its top as it takes an answered one's place", () => {
		// 700 tall under a line of 30: its answers would stand where the answered card's were
		const room = { scrollHeight: 1200, clientHeight: ROOM, over: 30 }
		assert.strictEqual(heldAt({ cards: 3, fromEnd: 0 }, room, { top: 500, height: 700 }), 470)
	})

	it("keeps the place for one that is seen whole there", () => {
		const room = { scrollHeight: 1200, clientHeight: ROOM, over: 30 }
		assert.strictEqual(heldAt({ cards: 3, fromEnd: 0 }, room, { top: 735, height: 465 }), 705)
	})
})
