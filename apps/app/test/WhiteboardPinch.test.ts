import { assert, describe, it } from "vitest"
import { handlesShown, pinchBetween } from "../src/ui/uicontext/components/canvas/Viewport.core.ts"
import { aim } from "../src/ui/uicontext/components/canvas/Hit.ts"
import { indexScene } from "../src/ui/uicontext/components/canvas/Scene.ts"
import type { Shape } from "../src/ui/uicontext/components/canvas/Scene.ts"
import type {
	CanvasViewportModel,
	CanvasViewportProps,
} from "../src/ui/uicontext/components/canvas/Viewport.core.ts"

// Two fingers on a touch screen: what the canvas is told they did between two moments. What the
// canvas makes of it (the zoom, the pan) is in WhiteboardCanvas.test.ts.

describe("two fingers on the canvas", () => {
	const was = [
		{ x: 160, y: 500 },
		{ x: 230, y: 500 },
	] as const

	it("say how much further apart they are, about their middle", () => {
		assert.deepStrictEqual(
			pinchBetween(was, [
				{ x: 125, y: 500 },
				{ x: 265, y: 500 },
			]),
			{ x: 195, y: 500, scale: 2, dx: 0, dy: 0 },
		)
	})

	it("say how far their middle moved when they move together: a pan, no zoom", () => {
		assert.deepStrictEqual(
			pinchBetween(was, [
				{ x: 180, y: 520 },
				{ x: 250, y: 520 },
			]),
			{ x: 215, y: 520, scale: 1, dx: 20, dy: 20 },
		)
	})

	it("have nothing to scale by when both are on one spot", () => {
		const spot = [
			{ x: 5, y: 5 },
			{ x: 5, y: 5 },
		] as const
		assert.strictEqual(
			pinchBetween(spot, [
				{ x: 0, y: 5 },
				{ x: 10, y: 5 },
			]).scale,
			1,
		)
	})
})

// A corner handle is a few pixels wide. A pointer hits it; a finger lands near it, and takes the
// corner it is nearest to: what a press lands on is `aim`'s to say, with the wider reach a finger
// has.
describe("a finger near a corner handle", () => {
	const shapes: ReadonlyArray<Shape> = [
		{ id: "a", kind: "rect", name: "a", parent: null, x: 120, y: 520, w: 140, h: 100 },
	]
	const camera = { x: 0, y: 0, zoom: 1 }
	const model = (): CanvasViewportModel => ({
		camera,
		size: { w: 1280, h: 800 },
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
	})
	const props: CanvasViewportProps = {
		label: "Board",
		shapes,
		selection: ["a"],
		tool: "select",
		sketch: true,
	}
	const on = (x: number, y: number) => {
		const index = indexScene(shapes)
		return aim(
			index,
			camera,
			{ x, y },
			{
				tool: "select",
				fine: false,
				selection: ["a"],
				scope: null,
				deep: false,
				sketch: true,
				edit: true,
				double: false,
				shift: false,
				handles: handlesShown(index, camera, props, model()),
			},
		)
	}

	it("takes hold of the corner from just inside the shape, where it would have moved it", () => {
		assert.deepStrictEqual(on(254, 614), { _tag: "Handle", handle: "se" })
	})

	it("takes the corner over the turn handle when it is close to the corner", () => {
		assert.deepStrictEqual(on(263, 623), { _tag: "Handle", handle: "se" })
	})

	it("leaves the turn handle its touches further out", () => {
		// the turn handle's own middle, past the corner's reach
		assert.deepStrictEqual(on(274, 634), { _tag: "Handle", handle: "rotate" })
	})

	it("takes the nearer of two corners", () => {
		const near: ReadonlyArray<Shape> = [
			{ id: "a", kind: "rect", name: "a", parent: null, x: 100, y: 100, w: 16, h: 10 },
		]
		const index = indexScene(near)
		assert.deepStrictEqual(
			aim(
				index,
				camera,
				{ x: 110, y: 100 },
				{
					tool: "select",
					fine: false,
					selection: ["a"],
					scope: null,
					deep: false,
					sketch: true,
					edit: true,
					double: false,
					shift: false,
					handles: handlesShown(index, camera, { ...props, shapes: near }, model()),
				},
			),
			{ _tag: "Handle", handle: "ne" },
		)
	})

	it("changes nothing away from a corner: an edge stays an edge, the middle moves", () => {
		assert.deepStrictEqual(on(260, 570), { _tag: "Handle", handle: "e" })
		// the middle of what is picked is the press that moves it
		assert.strictEqual(on(190, 570)._tag, "Selection")
	})
})
