import { assert, describe, it } from "vitest"
import { picturesIn, withPictures } from "../src/whiteboard/BoardFonts.ts"
import { boardLook } from "../src/whiteboard/BoardLook.ts"

// A whiteboard as an agent sees it: the picture a person saves, of the shapes sent with the
// question, carrying the photos it draws.

const shapes = [
	{ id: "a", kind: "rect", name: "A", parent: null, x: 0, y: 0, w: 100, h: 100 },
	{
		id: "p",
		kind: "image",
		name: "P",
		parent: null,
		x: 200,
		y: 0,
		w: 100,
		h: 100,
		src: "/api/files/one",
	},
	// a shape of a kind the canvas doesn't know is left out
	{ id: "x", kind: "hologram", name: "?", x: 0, y: 0, w: 1, h: 1 },
]
const asked = (ids: ReadonlyArray<string>, scale = 1) =>
	boardLook({ _tag: "Board", shapes, ids, scale })

describe("a whiteboard an agent looks at", () => {
	it("is the whole board, or only the shapes named", () => {
		const all = asked([])
		assert.deepEqual([all?.w, all?.h, all?.scale], [348, 148, 1])
		assert.include(all?.svg ?? "", "/api/files/one")
		const one = asked(["a"], 2)
		assert.deepEqual([one?.w, one?.scale], [148, 2])
		assert.notInclude(one?.svg ?? "", "/api/files/one")
		assert.isNull(boardLook({ _tag: "Board", shapes: [], ids: [], scale: 1 }))
	})

	it("is drawn smaller when it is wider than a look may be", () => {
		const wide = { id: "w", kind: "rect", name: "W", parent: null, x: 0, y: 0, w: 15_952, h: 10 }
		assert.strictEqual(boardLook({ _tag: "Board", shapes: [wide], ids: [], scale: 1 })?.scale, 0.5)
	})

	// SEEN in the code: a saved picture named the board's photos by address, and what is drawn onto
	// a PNG fetches nothing, so a photo was an empty place in it
	it("holds its photos itself, each read once", () => {
		const svg = asked([])?.svg ?? ""
		assert.deepEqual(picturesIn(svg + svg), ["/api/files/one"])
		const held = withPictures(svg, new Map([["/api/files/one", "data:image/png;base64,AA"]]))
		assert.include(held, 'href="data:image/png;base64,AA"')
		assert.deepEqual(picturesIn(held), [])
	})
})
