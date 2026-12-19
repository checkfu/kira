import { assert, describe, it } from "vitest"
import type { Shape } from "../src/ui/uicontext/components/canvas/Scene.ts"
import {
	CanvasViewportMessage,
	reduce,
} from "../src/ui/uicontext/components/canvas/Viewport.core.ts"
import type {
	CanvasViewportModel,
	CanvasViewportProps,
} from "../src/ui/uicontext/components/canvas/Viewport.core.ts"

// SEEN (KIR-1270): a sticky note being typed in that someone else removed took the typed words
// with it, with no word. The canvas says them when the typing ends, for the page to keep.

const note: Shape = {
	id: "note",
	kind: "sticky",
	name: "note",
	parent: null,
	x: 0,
	y: 0,
	w: 200,
	h: 200,
	text: "Ship it",
}
const props = (shapes: ReadonlyArray<Shape>): CanvasViewportProps => ({
	label: "Board",
	shapes,
	selection: [],
	tool: "select",
	sketch: true,
	can: ["edit"],
})
const typing: CanvasViewportModel = {
	camera: { x: 0, y: 0, zoom: 1 },
	size: { w: 800, h: 600 },
	gesture: { _tag: "Idle" },
	hover: null,
	pointer: null,
	space: false,
	alt: false,
	scope: null,
	editing: "note",
	draft: "Edited while gone",
	holdDraft: false,
	revealed: null,
	pendingReveal: null,
	trail: [],
	nonce: "t",
	counter: 0,
}
const escape = CanvasViewportMessage.PressedDraftKey({ key: "Escape", mod: false })

describe("words typed in a shape someone else takes away", () => {
	it("are said when the typing ends, and kept as ever while the shape is there", () => {
		const gone = reduce(props([]), typing, escape)
		assert.isNull(gone.model.editing)
		assert.deepStrictEqual(
			gone.events.map((event) => event._tag),
			["LostDraft"],
		)
		assert.deepStrictEqual(gone.events[0], { _tag: "LostDraft", text: "Edited while gone" })
		// no words typed: nothing to say
		assert.deepStrictEqual(reduce(props([]), { ...typing, draft: " " }, escape).events, [])
		// the shape still there: its words are written, as they always were
		const kept = reduce(props([note]), typing, escape)
		assert.notInclude(
			kept.events.map((event) => event._tag),
			"LostDraft",
		)
		assert.include(
			kept.events.map((event) => event._tag),
			"RequestedChange",
		)
	})
})
