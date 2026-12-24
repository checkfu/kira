import { assert, describe, it } from "vitest"
import {
	leaving,
	Mode,
	NEW_PEN,
	penAway,
	penOf,
	playEnded,
	playingOf,
	pointsClosed,
	pointsOf,
	presented,
	presentingOf,
	typed,
	typingOf,
} from "../src/design/Mode.ts"

// What a design's canvas is being used for: every state, what is kept of each when it is left,
// and each way one ends.

const frame = { id: "card", x: 0, y: 0 }
const point = (x: number, y: number) => ({ x, y, hx: 0, hy: 0 })
const typing = Mode.Typing({ layer: "title" })
const penUp = Mode.Drawing({ pen: NEW_PEN })
const onePoint = Mode.Drawing({ pen: { ...NEW_PEN, frame, points: [point(1, 1)] } })
const path = Mode.Drawing({ pen: { ...NEW_PEN, frame, points: [point(1, 1), point(9, 9)] } })
const editing = Mode.Editing({
	points: { layer: "mark", closed: false, points: [point(1, 1)], held: null, current: null },
})
const presenting = Mode.Presenting({ at: 1, trail: ["other"] })
const playing = Mode.Playing({ frame: "card", trail: [], arriving: false })
const all = [Mode.Idle(), typing, penUp, onePoint, path, editing, presenting, playing]

describe("what a design's canvas is being used for", () => {
	it("keeps a path the pen has two points of when another use starts, and nothing else", () => {
		assert.strictEqual(leaving(path), "keep-path")
		for (const mode of [Mode.Idle(), typing, penUp, onePoint, editing, presenting, playing]) {
			assert.strictEqual(leaving(mode), "nothing")
		}
	})

	it("ends typing only for the text being typed, and only while typing", () => {
		assert.deepStrictEqual(typed(typing, "title"), Mode.Idle())
		// the words of a text left earlier arrive late: what started since stays
		assert.deepStrictEqual(typed(typing, "other"), typing)
		for (const mode of [Mode.Idle(), penUp, path, editing, presenting, playing]) {
			assert.deepStrictEqual(typed(mode, "title"), mode)
		}
	})

	it("puts the pen away, closes the points and ends presenting, each only from its own state", () => {
		for (const mode of all) {
			assert.deepStrictEqual(penAway(mode), mode._tag === "Drawing" ? Mode.Idle() : mode)
			assert.deepStrictEqual(pointsClosed(mode), mode._tag === "Editing" ? Mode.Idle() : mode)
			assert.deepStrictEqual(presented(mode), mode._tag === "Presenting" ? Mode.Idle() : mode)
			assert.deepStrictEqual(playEnded(mode), mode._tag === "Playing" ? Mode.Idle() : mode)
		}
	})

	it("says what each state holds, and nothing for the others", () => {
		for (const mode of all) {
			assert.strictEqual(typingOf(mode), mode._tag === "Typing" ? "title" : null)
			assert.strictEqual(penOf(mode), mode._tag === "Drawing" ? mode.pen : null)
			assert.strictEqual(pointsOf(mode), mode._tag === "Editing" ? mode.points : null)
			assert.strictEqual(presentingOf(mode), mode._tag === "Presenting" ? mode : null)
			assert.strictEqual(playingOf(mode), mode._tag === "Playing" ? mode : null)
		}
	})
})
