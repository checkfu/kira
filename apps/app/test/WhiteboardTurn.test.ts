import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import {
	handleAt,
	handlePoints,
	TURN_PX,
	turnPoint,
} from "../src/ui/uicontext/components/canvas/Hit.ts"
import type { Shape } from "../src/ui/uicontext/components/canvas/Scene.ts"
import {
	CanvasViewportMessage,
	reduce,
} from "../src/ui/uicontext/components/canvas/Viewport.core.ts"
import type {
	CanvasViewportModel,
	CanvasViewportProps,
} from "../src/ui/uicontext/components/canvas/Viewport.core.ts"
import { CanvasViewport } from "../src/ui/uicontext/components/canvas/Viewport.ts"
import { world } from "./world.ts"

// The round handle above what is picked: dragged, it turns it. Turning was only from zones past the
// corners that nothing showed.

const box = (id: string, x: number): Shape => ({
	id,
	kind: "rect",
	name: id,
	parent: null,
	x,
	y: 0,
	w: 100,
	h: 100,
})
const line: Shape = {
	id: "line",
	kind: "line",
	name: "line",
	parent: null,
	x: 0,
	y: 200,
	w: 100,
	h: 0,
	from: { x: 0, y: 200 },
	to: { x: 100, y: 200 },
}
const shapes = [box("a", 0), box("b", 200), line]
const at100 = { x: 0, y: 0, zoom: 1 }

const Canvas = Html.component({
	name: "Canvas",
	props: Schema.Struct({ picked: Schema.Array(Schema.String), locked: Schema.Boolean }),
	model: Schema.Struct({}),
	message: Schema.TaggedStruct("Heard", {}),
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		CanvasViewport(h, {
			key: "canvas",
			props: {
				label: "Board",
				shapes,
				selection: h.props.picked,
				tool: "select",
				sketch: true,
				can: h.props.locked ? [] : ["edit"],
			},
			onEmit: () => undefined,
		}),
})

const handle = Locator.attr("data-turn", "")

describe("the turn handle", () => {
	it("is straight above the middle of the box, and goes round with it", () => {
		const b = { x: 0, y: 0, w: 100, h: 100 }
		assert.deepStrictEqual(turnPoint(at100, b, 0), { x: 50, y: -TURN_PX })
		const turned = turnPoint(at100, b, 90)
		assert.closeTo(turned.x, 100 + TURN_PX, 0.001)
		assert.closeTo(turned.y, 50, 0.001)
		assert.strictEqual(
			handleAt(at100, b, 0, { x: 50, y: -TURN_PX }, { resizable: true, rotatable: true }),
			"rotate",
		)
	})

	it("shows for one shape and for several, not for a line, nor where nothing can be changed", async () => {
		const { layer } = world(() => {})
		await Effect.gen(function* () {
			for (const [picked, locked, shows] of [
				[["a"], false, true],
				[["a", "b"], false, true],
				[["line"], false, false],
				[["a"], true, false],
				[[], false, false],
			] as const) {
				const page = yield* HtmlPlay.make(Canvas, { picked: [...picked], locked })
				yield* page.expect(HtmlLocator.role("application", { name: "Board" })).toExist()
				const found = page.expect(handle)
				yield* shows ? found.toExist() : found.toBeAbsent()
			}
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("turns what is picked as it is dragged, by fifteens with Shift", () => {
		const props: CanvasViewportProps = {
			label: "Board",
			shapes,
			selection: ["a"],
			tool: "select",
			sketch: true,
		}
		const rested: CanvasViewportModel = {
			camera: at100,
			size: { w: 800, h: 600 },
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
		const none = { shift: false, alt: false, mod: false }
		const turnedTo = (x: number, y: number, shift: boolean) => {
			const pressed = reduce(
				props,
				rested,
				CanvasViewportMessage.PressedPointer({
					x: 50,
					y: -TURN_PX,
					by: "mouse",
					button: 0,
					clicks: 1,
					...none,
				}),
			).model
			const moved = reduce(
				props,
				pressed,
				CanvasViewportMessage.MovedPointer({ x, y, by: "mouse", ...none, shift }),
			).model
			return reduce(
				props,
				moved,
				CanvasViewportMessage.ReleasedPointer({ x, y, ...none, shift }),
			).events.flatMap((event) =>
				event._tag === "RequestedChange"
					? event.changes.flatMap((change) =>
							change._tag === "Patch" ? change.patches.map((each) => each.patch.rotation) : [],
						)
					: [],
			)
		}
		// a quarter turn: from above the box's middle to beside it
		assert.deepStrictEqual(turnedTo(150, 50, false), [90])
		// near 45 degrees, with Shift: 45
		assert.deepStrictEqual(turnedTo(50 + 70, 50 - 66, true), [45])
	})
})

describe("the resize handles", () => {
	const b = { x: 0, y: 0, w: 200, h: 150 }
	const at = (x: number, y: number) =>
		handleAt(at100, b, 0, { x, y }, { resizable: true, rotatable: true })

	it("keeps the corners, and gives an edge only its outside half", () => {
		// a corner takes the press from all around itself, as it always has
		assert.strictEqual(at(-3, -3), "nw")
		assert.strictEqual(at(203, 153), "se")
		// the band of a side lies outside the box: four pixels out takes the edge, and so does
		// the edge's own line
		assert.strictEqual(at(100, -4), "n")
		assert.strictEqual(at(100, 0), "n")
		assert.strictEqual(at(204, 75), "e")
	})

	it("lets a press inside the box move it, never resize it", () => {
		// a pixel inside any of the four edges is the box's own inside
		assert.strictEqual(at(100, 1), null)
		assert.strictEqual(at(100, 75), null)
		assert.strictEqual(at(199, 75), null)
		assert.strictEqual(at(101, 149), null)
	})

	it("keeps a side narrower than four reaches for moving", () => {
		const small = { x: 0, y: 0, w: 20, h: 20 }
		const on = (x: number, y: number) =>
			handleAt(at100, small, 0, { x, y }, { resizable: true, rotatable: true })
		assert.strictEqual(on(10, -4), null)
		assert.strictEqual(on(-4, 10), null)
		// its corners still take a press
		assert.strictEqual(on(-3, -3), "nw")
	})

	it("goes round with the box", () => {
		const turned = handlePoints(at100, b, 30)
		const mid = { x: (turned.nw.x + turned.ne.x) / 2, y: (turned.nw.y + turned.ne.y) / 2 }
		const dx = turned.ne.x - turned.nw.x
		const dy = turned.ne.y - turned.nw.y
		const len = Math.hypot(dx, dy)
		const out = { x: mid.x + (dy / len) * 4, y: mid.y - (dx / len) * 4 }
		// two pixels in, clear of the band's inner edge
		const in2 = { x: mid.x - (dy / len) * 2, y: mid.y + (dx / len) * 2 }
		assert.strictEqual(handleAt(at100, b, 30, out, { resizable: true, rotatable: true }), "n")
		assert.strictEqual(handleAt(at100, b, 30, in2, { resizable: true, rotatable: true }), null)
	})
})
