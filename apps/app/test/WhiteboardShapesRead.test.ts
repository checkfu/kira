import { SHAPES_READ } from "@kira/board/WhiteboardOldPages"
import { assert, it } from "vitest"
import { Shape } from "../src/ui/uicontext/components/canvas/Scene.ts"

// A page says which shapes it reads, so the board keeps what an older one leaves out. A field added
// to a shape without a step of SHAPES_READ is one a page from before it can take away.

it("a shape with another field is another SHAPES_READ", () => {
	const fields = Object.keys(Shape.fields).length
	assert.deepStrictEqual(
		{ SHAPES_READ, fields },
		{ SHAPES_READ: 3, fields: 49 },
		"a shape gained or lost a field: step SHAPES_READ in packages/board/src/WhiteboardOldPages.ts, then say both numbers here",
	)
})
