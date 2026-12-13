import { fromHtml } from "@kira/board/CanvasHtml"
import { assert, describe, it } from "vitest"
import { drawingOf, pathOf } from "../src/design/Pen.ts"

const at = (x: number, y: number, hx = 0, hy = 0) => ({ x, y, hx, hy })

describe("the pen", () => {
	it("draws straight between points without handles, and curves through those with", () => {
		assert.strictEqual(pathOf([at(0, 0), at(10, 0), at(10, 10)], false), "M0 0 L10 0 L10 10")
		assert.strictEqual(
			pathOf([at(0, 0), at(10, 0, 0, 5)], false),
			// the second point's incoming handle mirrors its outgoing one
			"M0 0 C0 0 10 -5 10 0",
		)
		assert.strictEqual(pathOf([at(0, 0), at(10, 0), at(10, 10)], true), "M0 0 L10 0 L10 10 L0 0 Z")
		// two points close nothing
		assert.strictEqual(pathOf([at(0, 0), at(10, 0)], true), "M0 0 L10 0")
		assert.strictEqual(pathOf([], false), "")
	})

	it("ends as a drawing placed in its frame where it was drawn, with room for its line and handles", () => {
		const html = drawingOf([at(110, 220), at(150, 220, 0, 10)], false, { x: 100, y: 200 })
		const read = fromHtml(html)
		assert.isObject(read)
		const [drawing] = typeof read === "string" ? [] : read.layers
		assert.strictEqual(drawing?.kind, "vector")
		assert.strictEqual(drawing?.name, "Path")
		// from the frame's corner, less the line's room; as wide as the points, as tall as the handles
		assert.deepStrictEqual(Object.fromEntries(drawing?.styles ?? []), {
			position: "absolute",
			left: "8px",
			top: "8px",
			width: "44px",
			height: "24px",
		})
		assert.include(drawing?.content ?? "", 'viewBox="0 0 44 24"')
		assert.include(drawing?.content ?? "", 'd="M2 12 C2 12 42 2 42 12"')
	})
})
