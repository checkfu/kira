import type { WhiteboardChange } from "@kira/board/Whiteboards"
import { assert, describe, it } from "vitest"
import {
	answered,
	cleared,
	holdsBack,
	openComment,
	pinned,
	pressed,
	readsNow,
	Saving,
	ranLate,
	savingAtRest,
	savingWords,
	Side,
	stepped,
	toggled,
} from "../src/whiteboard/PageState.ts"

// The whiteboard page's two states, each move from each state.

const a: ReadonlyArray<WhiteboardChange> = [{ _tag: "Remove", ids: ["a"] }]
const b: ReadonlyArray<WhiteboardChange> = [{ _tag: "Remove", ids: ["b"] }]

describe("saving a whiteboard's steps", () => {
	it("reads the board on a nudge only when none of this person's changes are on their way", () => {
		assert.strictEqual(readsNow(Saving.Saved({ taken: 3 })), true)
		assert.strictEqual(readsNow(Saving.Sending({ queued: [], taken: 3, late: false })), false)
		assert.strictEqual(readsNow(Saving.Sending({ queued: [...a], taken: 3, late: false })), false)
		// and once the call is answered with nothing waiting, it reads again
		assert.strictEqual(
			readsNow(answered(Saving.Sending({ queued: [], taken: 3, late: false }), 4).saving),
			true,
		)
	})

	it("sends a step at once when no call is out", () => {
		assert.deepStrictEqual(stepped(Saving.Saved({ taken: 3 }), a), {
			saving: Saving.Sending({ queued: [], taken: 3, late: false }),
			send: a,
		})
	})

	it("queues a step behind the call that is out", () => {
		assert.deepStrictEqual(stepped(Saving.Sending({ queued: a, taken: 3, late: false }), b), {
			saving: Saving.Sending({ queued: [...a, ...b], taken: 3, late: false }),
			send: null,
		})
	})

	it("is saved once the call is taken and nothing queued", () => {
		assert.deepStrictEqual(answered(Saving.Sending({ queued: [], taken: 3, late: false }), 4), {
			saving: Saving.Saved({ taken: 4 }),
			send: null,
		})
	})

	it("sends what queued once the call is taken", () => {
		assert.deepStrictEqual(answered(Saving.Sending({ queued: b, taken: 3, late: false }), 4), {
			saving: Saving.Sending({ queued: [], taken: 4, late: false }),
			send: b,
		})
	})

	it("lets go of what queued behind a refused call, and keeps the count", () => {
		assert.deepStrictEqual(answered(Saving.Sending({ queued: b, taken: 3, late: false }), null), {
			saving: Saving.Saved({ taken: 3 }),
			send: null,
		})
	})

	it("says a call is late until it is answered, and starts the next one anew", () => {
		const out = Saving.Sending({ queued: [], taken: 3, late: false })
		assert.strictEqual(savingWords(out), "Saving…")
		const late = ranLate(out)
		assert.strictEqual(savingWords(late), "Not saved yet")
		const queued = stepped(late, b).saving
		assert.strictEqual(savingWords(queued), "Not saved yet")
		assert.deepStrictEqual(answered(queued, 4), {
			saving: Saving.Sending({ queued: [], taken: 4, late: false }),
			send: b,
		})
		const saved = Saving.Saved({ taken: 3 })
		assert.strictEqual(ranLate(saved), saved)
		assert.strictEqual(savingWords(saved), "")
	})

	it("does nothing with an answer when no call is out", () => {
		const saved = Saving.Saved({ taken: 3 })
		assert.deepStrictEqual(answered(saved, 9), { saving: saved, send: null })
	})

	it("holds the board's scene back while a call is out, or the read is older than the last step", () => {
		assert.strictEqual(holdsBack(Saving.Sending({ queued: [], taken: 3, late: false }), 9), true)
		assert.strictEqual(holdsBack(Saving.Saved({ taken: 3 }), 2), true)
		assert.strictEqual(holdsBack(Saving.Saved({ taken: 3 }), 3), false)
	})

	it("comes back from history with nothing on its way", () => {
		// what was queued was never sent: it is let go, and the board's count is kept
		assert.deepStrictEqual(
			savingAtRest(Saving.Sending({ queued: [...a], taken: 4, late: false })),
			Saving.Saved({ taken: 4 }),
		)
		assert.deepStrictEqual(savingAtRest(Saving.Saved({ taken: 4 })), Saving.Saved({ taken: 4 }))
	})
})

describe("what is beside a whiteboard's canvas", () => {
	it("shows the comments with none open, and puts them away", () => {
		assert.deepStrictEqual(toggled(Side.Canvas()), Side.Comments({ open: null }))
		assert.deepStrictEqual(toggled(Side.Comments({ open: "c1" })), Side.Canvas())
	})

	it("opens a pin's comment, showing the comments if they were away", () => {
		assert.deepStrictEqual(pinned("c1"), Side.Comments({ open: "c1" }))
	})

	it("opens a comment pressed in the comments, and closes the one that was open", () => {
		assert.deepStrictEqual(
			pressed(Side.Comments({ open: null }), "c1"),
			Side.Comments({ open: "c1" }),
		)
		assert.deepStrictEqual(
			pressed(Side.Comments({ open: "c1" }), "c2"),
			Side.Comments({ open: "c2" }),
		)
		assert.deepStrictEqual(
			pressed(Side.Comments({ open: "c1" }), "c1"),
			Side.Comments({ open: null }),
		)
		assert.deepStrictEqual(pressed(Side.Canvas(), "c1"), Side.Canvas())
	})

	it("lets the open comment go, and says which is open", () => {
		assert.deepStrictEqual(cleared(Side.Comments({ open: "c1" })), Side.Comments({ open: null }))
		assert.deepStrictEqual(cleared(Side.Canvas()), Side.Canvas())
		assert.strictEqual(openComment(Side.Comments({ open: "c1" })), "c1")
		assert.strictEqual(openComment(Side.Canvas()), null)
	})
})
