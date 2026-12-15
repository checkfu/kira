import { assert, describe, it } from "vitest"
import type { LayoutGrid } from "../src/ui/uicontext/components/canvas/LayoutGrid.ts"
import { guideLines, guidePaths } from "../src/design/Guides.ts"

// a 400 by 200 frame, drawn at twice its size, its top-left corner at 10, 20 on the stage
const frame = { x: 10, y: 20, width: 800, height: 400 }
const columns: LayoutGrid = {
	id: "g1",
	pattern: "columns",
	count: 2,
	gutter: 20,
	margin: 10,
	size: 8,
}

describe("a frame's guides", () => {
	it("offer each column's edges to a carried layer, in the stage's pixels", () => {
		// 400 wide: margin 10, two columns of 180 with 20 between: 10-190 and 210-390, doubled
		assert.deepStrictEqual(guideLines(frame, 2, [columns]), {
			xs: [30, 390, 430, 790],
			ys: [],
		})
	})

	it("offer rows to the ys, and a square grid to both", () => {
		const rows: LayoutGrid = { ...columns, id: "g2", pattern: "rows", count: 1, margin: 0 }
		assert.deepStrictEqual(guideLines(frame, 2, [rows]), { xs: [], ys: [20, 420] })
		const squares: LayoutGrid = { ...columns, id: "g3", pattern: "grid", size: 100 }
		assert.deepStrictEqual(guideLines(frame, 2, [squares]), {
			xs: [210, 410, 610],
			ys: [220],
		})
	})

	it("offer nothing when they are hidden or there are none", () => {
		assert.deepStrictEqual(guideLines(frame, 2, []), { xs: [], ys: [] })
		assert.deepStrictEqual(guideLines(frame, 2, [{ ...columns, visible: false }]), {
			xs: [],
			ys: [],
		})
	})
})

describe("drawing a frame's guides", () => {
	it("fills the columns and strokes a square grid, in the frame's own pixels", () => {
		const drawn = guidePaths({ width: 400, height: 200 }, [columns])
		assert.strictEqual(drawn.bands, "M10,0L190,0L190,200L10,200ZM210,0L390,0L390,200L210,200Z")
		assert.strictEqual(drawn.lines, "")
		const squares = guidePaths({ width: 200, height: 100 }, [
			{ ...columns, pattern: "grid", size: 100 },
		])
		assert.strictEqual(squares.lines, "M100,0L100,100")
	})
})
