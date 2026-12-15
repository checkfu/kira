import { assert, describe, it } from "vitest"
import {
	applyChanges,
	connectorEnds,
	indexScene,
	runCommand,
} from "../src/ui/uicontext/components/canvas/Scene.ts"
import type { Shape } from "../src/ui/uicontext/components/canvas/Scene.ts"
import { reduce } from "../src/ui/uicontext/components/canvas/Viewport.core.ts"
import type {
	CanvasViewportModel,
	CanvasViewportProps,
} from "../src/ui/uicontext/components/canvas/Viewport.core.ts"
import {
	applyPick,
	boardStyle,
	styleOf,
	styleTargets,
} from "../src/ui/uicontext/components/whiteboard/style.ts"

// Small things a whiteboard got wrong, each found by reading the code and held here.

const shape = (
	id: string,
	kind: Shape["kind"],
	x: number,
	y: number,
	more: Partial<Shape> = {},
): Shape => ({
	id,
	kind,
	name: id,
	parent: null,
	x,
	y,
	w: 100,
	h: 100,
	...more,
})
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
const at = (x: number, y: number, target: string | null = null) => ({ x, y, target, ...keys })
/** A drag with a tool or on a handle: the scene after it. */
const dragged = (
	props: CanvasViewportProps,
	from: readonly [number, number],
	to: readonly [number, number],
	handle: string | null = null,
	target: string | null = null,
) => {
	const pressed = reduce(props, rested, {
		_tag: "PressedPointer",
		button: 0,
		clicks: 1,
		handle,
		label: false,
		...at(...from),
	}).model
	const moved = reduce(props, pressed, {
		_tag: "MovedPointer",
		pressed: true,
		...at(...to, target),
	}).model
	const { events } = reduce(props, moved, { _tag: "ReleasedPointer", ...at(...to, target) })
	return events.reduce(
		(shapes, event) =>
			event._tag === "RequestedChange" ? applyChanges(shapes, event.changes) : shapes,
		props.shapes,
	)
}

describe("a whiteboard", () => {
	it("flips an arrow's ends with everything else", () => {
		const shapes = [
			shape("a", "rect", 0, 0),
			shape("arrow", "arrow", 200, 0, { h: 60, from: { x: 200, y: 0 }, to: { x: 300, y: 60 } }),
		]
		const flipped = (command: "flip-x" | "flip-y") => {
			const after = applyChanges(
				shapes,
				runCommand(shapes, ["a", "arrow"], command, String).changes,
			)
			const index = indexScene(after)
			return connectorEnds(index, index.byId.get("arrow")!).flatMap((p) => [p.x, p.y])
		}
		// the picked shapes cover 0 to 300 across and 0 to 100 down
		assert.deepStrictEqual(flipped("flip-x"), [100, 0, 0, 60])
		assert.deepStrictEqual(flipped("flip-y"), [200, 100, 300, 40])
	})

	it("keeps no text alignment on a note, whose words are always centred", () => {
		const note = shape("n", "sticky", 0, 0)
		const words = shape("t", "text", 200, 0, { text: "Plan" })
		const pick = { _tag: "align", align: "right" } as const
		const { changes } = applyPick(boardStyle, [note, words], ["n", "t"], pick)
		const patched = changes.flatMap((change) =>
			change._tag === "Patch" ? change.patches.map((each) => each.id) : [],
		)
		assert.deepStrictEqual(patched, ["t"])
		// and the panel shows the text's own, with the note picked first
		const after = applyChanges([note, words], changes)
		assert.strictEqual(styleOf(boardStyle, after, styleTargets(after, ["n", "t"])).align, "right")
	})

	it("draws a new note as faint as the board's style says", () => {
		const props: CanvasViewportProps = {
			label: "Board",
			shapes: [],
			selection: [],
			tool: "sticky",
			sketch: true,
			drawStyle: { ...boardStyle, opacity: 0.5 },
		}
		assert.strictEqual(dragged(props, [0, 0], [100, 100])[0]?.opacity, 0.5)
	})

	it("lets go of an arrow when its shape is deleted, so the end can be tied again", () => {
		const shapes = [
			shape("a", "rect", 0, 0),
			shape("b", "rect", 300, 0),
			shape("arrow", "arrow", 100, 50, {
				from: { x: 0, y: 0, shape: "a" },
				to: { x: 0, y: 0, shape: "b" },
			}),
		]
		const after = applyChanges(shapes, [{ _tag: "Remove", ids: ["b"] }])
		const arrow = after.find((each) => each.id === "arrow")
		assert.deepStrictEqual(arrow?.to, { x: 294, y: 50 })
		assert.strictEqual(arrow?.from?.shape, "a")
		// tied again, to a shape drawn since
		const props: CanvasViewportProps = {
			label: "Board",
			shapes: [...after, shape("c", "rect", 300, 300)],
			selection: ["arrow"],
			tool: "select",
			sketch: true,
		}
		const tied = dragged(props, [294, 50], [350, 350], "end-to", "c").find(
			(each) => each.id === "arrow",
		)
		assert.strictEqual(tied?.to?.shape, "c")
	})
})
