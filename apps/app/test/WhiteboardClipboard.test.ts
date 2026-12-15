import { assert, describe, it } from "vitest"
import { readPaste } from "../src/ui/uicontext/components/canvas/Clipboard.ts"
import type { Shape } from "../src/ui/uicontext/components/canvas/Scene.ts"
import { COPY_STEP, forClipboard, steppedAside } from "../src/whiteboard/BoardClipboard.ts"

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
	it("goes out as what another board reads back: the same shapes, the board they are from, and a picture for other apps", () => {
		const out = forClipboard(shapes, ["a"], "w1")
		assert.isNotNull(out)
		const read = readPaste({ html: out?.html ?? "", text: "" })
		assert.deepStrictEqual(read, { _tag: "Layers", shapes: [{ ...box, copiedFrom: "w1" }] })
		// the text alone carries them too, where a clipboard takes no HTML
		assert.deepStrictEqual(readPaste({ html: "", text: out?.json ?? "" }), {
			_tag: "Layers",
			shapes: [{ ...box, copiedFrom: "w1" }],
		})
		assert.match(out?.html ?? "", /<svg/u)
	})

	it("has nothing to put out when nothing is picked", () => {
		assert.isNull(forClipboard(shapes, [], "w1"))
	})

	// SEEN in a browser: a duplicate, and a paste of the board's own copy, landed exactly on the
	// shape copied. Nothing looked different, so the key seemed to do nothing.
	it("steps a copy aside from the shape it would cover, and each next copy from the one before", () => {
		const copy = (id: string, at: number): Shape => ({ ...box, id, x: box.x + at, y: box.y + at })
		const place = (made: ReadonlyArray<Shape>, ids: ReadonlyArray<string>) =>
			steppedAside(shapes, made, ids).map((each) => [each.id, each.x, each.y])
		// one copy on its original: aside by a step
		assert.deepStrictEqual(place([...shapes, copy("c", 0)], ["c"]).at(-1), [
			"c",
			box.x + COPY_STEP,
			box.y + COPY_STEP,
		])
		// a second, with the first already a step aside: a step further
		const before = [...shapes, copy("c", COPY_STEP)]
		assert.deepStrictEqual(
			steppedAside(before, [...before, copy("d", 0)], ["d"])
				.map((each) => [each.id, each.x])
				.at(-1),
			["d", box.x + COPY_STEP * 2],
		)
		// a paste after a cut covers nothing: it lands where it was cut from
		assert.deepStrictEqual(steppedAside([dot], [dot, copy("c", 0)], ["c"]).at(-1), copy("c", 0))
		// a shape of another kind or size under it is not its twin
		const wide: Shape = { ...box, id: "w", w: 300 }
		assert.deepStrictEqual(steppedAside([wide], [wide, copy("c", 0)], ["c"]).at(-1), copy("c", 0))
		// what was there before is never moved
		assert.deepStrictEqual(place([...shapes, copy("c", 0)], ["c"]).slice(0, 2), [
			["a", box.x, box.y],
			["b", dot.x, dot.y],
		])
	})
})
