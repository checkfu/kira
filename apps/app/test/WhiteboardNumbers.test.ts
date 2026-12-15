import { assert, describe, it } from "vitest"
import { sceneToSvg } from "../src/ui/uicontext/components/canvas/Export.ts"
import type { Shape } from "../src/ui/uicontext/components/canvas/Scene.ts"
import { dashArray, ROUND, shapePaths } from "../src/ui/uicontext/components/canvas/Sketch.ts"
import { reduce } from "../src/ui/uicontext/components/canvas/Viewport.core.ts"
import type { CanvasViewportModel } from "../src/ui/uicontext/components/canvas/Viewport.core.ts"
import {
	applyPick,
	boardStyle,
	fontSizes,
	nearest,
	strokeWidths,
	styleRows,
} from "../src/ui/uicontext/components/whiteboard/style.ts"

// The weights, sizes and corners a whiteboard draws with.

const shape = (more: Partial<Shape> = {}): Shape => ({
	id: "a",
	kind: "rect",
	name: "a",
	parent: null,
	x: 0,
	y: 0,
	w: 400,
	h: 200,
	strokes: [{ id: "s", color: "#1E1E1E" }],
	strokeWidth: 2,
	...more,
})
const area = (more: Partial<Shape>) => shapePaths(shape(more), false).area

const rested: CanvasViewportModel = {
	camera: { x: 0, y: 0, zoom: 1 },
	size: { w: 1000, h: 800 },
	gesture: { _tag: "Idle" },
	hover: null,
	pointer: null,
	space: false,
	alt: false,
	scope: null,
	editing: null,
	draft: "",
	holdDraft: false,
	revealed: null,
	pendingReveal: null,
	trail: [],
	nonce: "t",
	counter: 0,
}
const keys = { shift: false, alt: false, mod: false }

/** What dragging a tool over the board draws. */
const drawn = (tool: "rect" | "diamond" | "ellipse") => {
	const props = {
		label: "Board",
		shapes: [],
		selection: [],
		tool,
		sketch: true,
		drawStyle: boardStyle,
		idPrefix: "t",
	}
	const at = { target: null, ...keys }
	const pressed = reduce(props, rested, {
		_tag: "PressedPointer",
		x: 0,
		y: 0,
		button: 0,
		clicks: 1,
		handle: null,
		label: false,
		...at,
	}).model
	const dragged = reduce(props, pressed, {
		_tag: "MovedPointer",
		x: 400,
		y: 200,
		pressed: true,
		...at,
	}).model
	const event = reduce(props, dragged, { _tag: "ReleasedPointer", x: 400, y: 200, ...at }).events[0]
	const change = event?._tag === "RequestedChange" ? event.changes[0] : undefined
	return change?._tag === "Create" ? change.shapes[0] : undefined
}

describe("what a whiteboard draws with", () => {
	it("draws a box with a 2 pixel line, round corners and a solid fill", () => {
		const box = drawn("rect")
		assert.deepInclude(box, { strokeWidth: 2, radius: ROUND })
		assert.isUndefined(box?.fillStyle)
		assert.strictEqual(drawn("diamond")?.radius, ROUND)
		assert.strictEqual(drawn("ellipse")?.radius, 0)
	})

	it("rounds a large box by 32, and a small one by a quarter of its shorter side", () => {
		assert.include(area({ radius: ROUND }), "A32 32")
		assert.include(area({ radius: ROUND, h: 80 }), "A20 20")
		// a box kept with the radius this had before keeps it
		assert.include(area({ radius: 8 }), "A8 8")
		assert.notInclude(area({}), "A")
	})

	it("rounds a diamond, and leaves one kept without a radius sharp", () => {
		assert.include(area({ kind: "diamond", radius: ROUND }), "C")
		assert.notInclude(area({ kind: "diamond" }), "C")
	})

	it("dashes by the line's width, the same on the board and in an export", () => {
		assert.strictEqual(dashArray("dashed", 2), "8 10")
		assert.strictEqual(dashArray("dotted", 2), "1.5 8")
		assert.isUndefined(dashArray("solid", 2))
		const svg =
			sceneToSvg([shape({ dash: "dashed" })], { sketch: true, background: null })?.svg ?? ""
		assert.include(svg, 'stroke-dasharray="8 10"')
	})

	it("shows the nearest width and size for one no longer offered, and keeps the shape's own", () => {
		assert.deepStrictEqual(
			strokeWidths.map((each) => each.value),
			[1, 2, 4],
		)
		assert.strictEqual(nearest(strokeWidths, 7), 4)
		assert.strictEqual(nearest(strokeWidths, 2), 2)
		assert.strictEqual(nearest(fontSizes, 40), 36)
	})

	it("offers edges for what has corners", () => {
		assert.isTrue(styleRows("rect", []).edges)
		assert.isTrue(styleRows("diamond", []).edges)
		assert.isFalse(styleRows("ellipse", []).edges)
		const diamond = shape({ kind: "diamond" })
		const { changes } = applyPick(boardStyle, [diamond], ["a"], { _tag: "edges", edges: "round" })
		assert.deepInclude(changes[0], {
			_tag: "Patch",
			patches: [{ id: "a", patch: { radius: ROUND } }],
		})
	})

	it("moves what is picked by 5 with Shift and an arrow, and by 1 without", () => {
		const moved = (shift: boolean) => {
			const props = {
				label: "Board",
				shapes: [shape()],
				selection: ["a"],
				tool: "select" as const,
				sketch: true,
			}
			const event = reduce(props, rested, {
				_tag: "PressedKey",
				key: "ArrowRight",
				repeat: false,
				...keys,
				shift,
			}).events[0]
			const change = event?._tag === "RequestedChange" ? event.changes[0] : undefined
			return change?._tag === "Patch" ? change.patches[0]?.patch.x : undefined
		}
		assert.strictEqual(moved(true), 5)
		assert.strictEqual(moved(false), 1)
	})
})
