import { assert, describe, it } from "vitest"
import { heldAt } from "../src/AsksRoom.ts"

// Where the room is scrolled to as a card comes or goes: the card under a person's thumb stays there.

const ROOM = 495

describe("the room what waits for a person stands in", () => {
	it("starts the first card from its top, however long it is", () => {
		assert.strictEqual(
			heldAt({ cards: 0, fromEnd: 0 }, { scrollHeight: 720, clientHeight: ROOM }),
			0,
		)
	})

	it("keeps the answers a person is at in their place as another comes above", () => {
		const at = heldAt({ cards: 1, fromEnd: 0 }, { scrollHeight: 983, clientHeight: ROOM })
		assert.strictEqual(at + ROOM, 983)
	})

	it("keeps the lines a person is reading in their place, short of the answers", () => {
		// one long card, read from its top: 225 of it lie below
		const at = heldAt({ cards: 1, fromEnd: 225 }, { scrollHeight: 983, clientHeight: ROOM })
		assert.strictEqual(at, 263)
	})
})
