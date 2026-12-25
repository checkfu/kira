import { assert, describe, it } from "vitest"
import { watched } from "../src/Chat.ts"

// A channel is marked seen while its page is open and something in it is new. A reader who marks it
// unread from a message is not undone by that: the mark stays where they put it until they leave.

const channel = (seenAt: number | null, unread: number, mentions = 0) => ({
	id: "c1",
	seenAt,
	unread,
	mentions,
})

describe("a visit to a channel", () => {
	it("marks the channel seen while something is new, and keeps where it had last been", () => {
		const first = watched(null, channel(100, 2))
		assert.isTrue(first.mark)
		assert.deepStrictEqual(first.visit, { channel: "c1", at: 100, peak: 100, held: false })
		// the mark moved on: nothing is new, nothing to mark, the line over the new ones stays put
		const second = watched(first.visit, channel(500, 0))
		assert.isFalse(second.mark)
		assert.strictEqual(second.visit.at, 100)
		assert.strictEqual(second.visit.peak, 500)
	})

	it("marks it seen where only the reader's own bot calls them, which is not counted as new", () => {
		const first = watched(null, channel(100, 0, 1))
		assert.isTrue(first.mark)
		assert.isFalse(watched(first.visit, channel(500, 0)).mark)
	})

	it("is not undone when the reader marks it unread: the page stands open and does not mark", () => {
		const seen = watched(watched(null, channel(100, 2)).visit, channel(500, 0))
		const marked = watched(seen.visit, channel(250, 3))
		assert.isFalse(marked.mark)
		assert.isTrue(marked.visit.held)
		// the line over what is new moves to where they put it
		assert.strictEqual(marked.visit.at, 250)
		// and stays held while the page stands open, whatever comes
		const later = watched(marked.visit, channel(250, 4))
		assert.isFalse(later.mark)
		assert.isTrue(later.visit.held)
	})

	it("starts again in another channel, or after the reader has left and come back", () => {
		const held = watched(
			watched(watched(null, channel(100, 1)).visit, channel(500, 0)).visit,
			channel(250, 3),
		)
		assert.isTrue(held.visit.held)
		const other = watched(held.visit, { ...channel(50, 1), id: "c2" })
		assert.isTrue(other.mark)
		assert.isFalse(other.visit.held)
		// a fresh visit (the page was left, and opened again) has no visit behind it
		assert.isTrue(watched(null, channel(250, 3)).mark)
	})
})
