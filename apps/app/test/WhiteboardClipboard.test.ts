import { assert, describe, it } from "vitest"
import { readPaste } from "../src/ui/uicontext/components/canvas/Clipboard.ts"
import type { Shape } from "../src/ui/uicontext/components/canvas/Scene.ts"
import { forClipboard } from "../src/whiteboard/BoardClipboard.ts"

// A copy leaves the board: what is copied in one whiteboard pastes in another.

const box: Shape = { id: "a", kind: "rect", name: "Box", parent: null, x: 10, y: 20, w: 120, h: 80 }
const dot: Shape = {
	id: "b",
	kind: "ellipse",
	name: "Dot",
	parent: null,
	x: 200,
	y: 20,
	w: 40,
	h: 40,
}
const shapes: ReadonlyArray<Shape> = [box, dot]

describe("a whiteboard's copy", () => {
	it("goes out as what another board reads back: the same shapes, and a picture for other apps", () => {
		const out = forClipboard(shapes, ["a"])
		assert.isNotNull(out)
		const read = readPaste({ html: out?.html ?? "", text: "" })
		assert.deepStrictEqual(read, { _tag: "Layers", shapes: [box] })
		// the text alone carries them too, where a clipboard takes no HTML
		assert.deepStrictEqual(readPaste({ html: "", text: out?.json ?? "" }), {
			_tag: "Layers",
			shapes: [box],
		})
		assert.match(out?.html ?? "", /<svg/u)
	})

	it("has nothing to put out when nothing is picked", () => {
		assert.isNull(forClipboard(shapes, []))
	})
})
