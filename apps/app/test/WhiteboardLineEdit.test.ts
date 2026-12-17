import { assert, describe, it } from "vitest"
import { FIRST } from "../src/whiteboard/Choices.ts"
import { connectorLine } from "../src/ui/uicontext/components/canvas/Hit.ts"
import { isLoop } from "../src/ui/uicontext/components/canvas/Line.ts"
import { middles } from "../src/ui/uicontext/components/canvas/LineEdit.ts"
import { indexScene } from "../src/ui/uicontext/components/canvas/Scene.ts"
import type { Shape } from "../src/ui/uicontext/components/canvas/Scene.ts"
import { menuEntries } from "../src/whiteboard/BoardMenu.ts"
import { keys, worked } from "./worked.ts"
import type { MenuEntry } from "../src/ui/uicontext/components/Menu.core.ts"

// A line's points, changed after it is drawn: opened, dragged, added, taken away, each one step.

const line = (more: Partial<Shape> = {}): Shape => ({
	id: "l",
	kind: "line",
	name: "Line",
	parent: null,
	x: 100,
	y: 100,
	w: 200,
	h: 200,
	from: { x: 100, y: 100 },
	to: { x: 300, y: 300 },
	points: [[200, 0]],
	route: "straight",
	...more,
})

const box: Shape = {
	id: "b",
	kind: "rect",
	name: "Box",
	parent: null,
	x: 400,
	y: 250,
	w: 100,
	h: 100,
}

type Made = ReturnType<typeof worked>

const run = (made: Made) => {
	const shape = made.shapes().find((each) => each.id === "l")
	return shape === undefined
		? []
		: connectorLine(indexScene(made.shapes()), shape).map((p) => [Math.round(p.x), Math.round(p.y)])
}

const opened = (shapes: ReadonlyArray<Shape> = [line()]) => {
	const made = worked(shapes, "select", [])
	made.doubled([200, 100])
	return made
}

const START = [
	[100, 100],
	[300, 100],
	[300, 300],
]

const twice = (shape: Shape, mod = false) => {
	const made = worked([shape], "select", [])
	made.doubled([200, 100], { ...keys, mod })
	made.press("Escape")
	made.doubled([200, 100], { ...keys, mod })
	return made
}

describe("a line's points", () => {
	it("open with a double press on a line, with Mod on an arrow, and with Mod+Enter on either", () => {
		assert.strictEqual(opened().gesture()._tag, "LineEditing")
		const arrow = worked([line({ kind: "arrow" })], "select", ["l"])
		arrow.doubled([200, 100], { ...keys, mod: true })
		assert.strictEqual(arrow.gesture()._tag, "LineEditing")
		arrow.press("Escape")
		assert.strictEqual(arrow.gesture()._tag, "Idle")
		arrow.send({ _tag: "PressedKey", key: "Enter", repeat: false, ...keys, mod: true })
		assert.strictEqual(arrow.gesture()._tag, "LineEditing")
		// an elbow finds its own way
		const elbow = worked([line({ route: "elbow" })], "select", ["l"])
		elbow.send({ _tag: "AskedLineEdit", id: "l" })
		assert.strictEqual(elbow.gesture()._tag, "Idle")
	})

	// SEEN in a browser: a picked line's middle handle lies where people double-click it, and took the
	// press for its own, so neither the points nor an arrow's words opened
	it("open with a double press on the middle handle of a picked line, as anywhere on it", () => {
		assert.strictEqual(twice(line()).gesture()._tag, "LineEditing")
		assert.strictEqual(twice(line({ kind: "arrow" }), true).gesture()._tag, "LineEditing")
		assert.strictEqual(twice(line({ kind: "arrow" })).editing(), "l")
	})

	it("leave an elbow arrow to its words when it is pressed twice on a run's handle with Mod", () => {
		const { points: _, ...plain } = line({ kind: "arrow", route: "elbow" })
		const made = worked([plain], "select", ["l"])
		// the long run of this elbow stands at x 200 between y 100 and 300: its handle is its middle
		made.doubled([200, 200], { ...keys, mod: true })
		assert.strictEqual(made.editing(), "l")
	})

	it("move where they are dragged, shown on the way, as one step with the line still open", () => {
		const made = opened()
		const shown = made.pull([300, 100], [350, 60])
		const moved = [
			[100, 100],
			[350, 60],
			[300, 300],
		]
		assert.deepStrictEqual(run(made), moved)
		assert.deepStrictEqual(shown.get("l"), made.first())
		assert.strictEqual(made.gesture()._tag, "LineEditing")
		made.undo()
		assert.deepStrictEqual(run(made), START)
	})

	it("move together when several are picked with Shift", () => {
		const made = opened()
		made.pull([100, 100], [100, 100])
		made.pull([300, 100], [300, 100], { ...keys, shift: true })
		made.pull([300, 100], [310, 130])
		assert.deepStrictEqual(run(made), [
			[110, 130],
			[310, 130],
			[300, 300],
		])
	})

	it("are added by a press with Alt on the middle handle too, which lies on the line", () => {
		const made = opened()
		made.pull([200, 100], [200, 100], { ...keys, alt: true })
		assert.deepStrictEqual(run(made), [
			[100, 100],
			[200, 100],
			[300, 100],
			[300, 300],
		])
	})

	it("are added by pulling the middle of a run, and with Alt on the line", () => {
		const made = opened()
		made.pull([200, 100], [200, 40])
		assert.deepStrictEqual(run(made), [
			[100, 100],
			[200, 40],
			[300, 100],
			[300, 300],
		])
		made.pull([300, 200], [300, 200], { ...keys, alt: true })
		assert.deepStrictEqual(run(made).at(-2), [300, 200])
		assert.strictEqual(run(made).length, 5)
	})

	it("are taken away with Delete, never below two", () => {
		const made = opened()
		made.pull([300, 100], [300, 100])
		made.press("Delete")
		assert.deepStrictEqual(run(made), [
			[100, 100],
			[300, 300],
		])
		made.pull([100, 100], [100, 100])
		made.press("Backspace")
		assert.strictEqual(run(made).length, 2)
	})

	it("close with a press on the empty board, and stay open with one on the line", () => {
		const made = opened()
		made.click([150, 100])
		assert.strictEqual(made.gesture()._tag, "LineEditing")
		made.click([700, 700])
		assert.strictEqual(made.gesture()._tag, "Idle")
	})

	it("leave an end on its shape, until that end itself is dragged off", () => {
		const tied = line({ to: { x: 450, y: 300, shape: "b" } })
		const made = opened([box, tied])
		made.pull([300, 100], [320, 80])
		const now = () => made.shapes().find((each) => each.id === "l")
		assert.strictEqual(now()?.to?.shape, "b")
		// the end is drawn on the box's edge, where the line toward the box's middle meets it
		made.pull([417, 244], [350, 500])
		assert.deepStrictEqual(now()?.to, { x: 350, y: 500 })
		made.pull([350, 500], [450, 300])
		assert.strictEqual(now()?.to?.shape, "b")
	})
})

describe("a picked line that is not open", () => {
	it("bends when the middle of a run is pulled, and is left as it was by a press there", () => {
		const { points: _, ...straight } = line()
		const made = worked([straight], "select", ["l"])
		assert.deepStrictEqual(middles(indexScene([straight]), straight), [{ x: 200, y: 200 }])
		made.pull([200, 200], [200, 200])
		assert.strictEqual(run(made).length, 2)
		made.pull([200, 200], [260, 140])
		assert.deepStrictEqual(run(made), [
			[100, 100],
			[260, 140],
			[300, 300],
		])
		assert.strictEqual(made.gesture()._tag, "Idle")
	})
})

const ring = () =>
	opened([
		line({
			to: { x: 100, y: 100 },
			points: [
				[200, 0],
				[200, 200],
			],
		}),
	])

describe("a closed line", () => {
	it("keeps its start and its end together", () => {
		const made = ring()
		made.pull([100, 100], [80, 90])
		assert.isTrue(isLoop(made.first()))
		assert.deepStrictEqual(run(made)[0], [80, 90])
		assert.deepStrictEqual(run(made).at(-1), [80, 90])
	})

	it("keeps them together when the end is dragged with the line only picked", () => {
		const made = ring()
		made.press("Escape")
		made.pull([100, 100], [60, 80])
		assert.deepStrictEqual(run(made), [
			[60, 80],
			[300, 100],
			[300, 300],
			[60, 80],
		])
	})

	it("opens when it is left with two points", () => {
		const made = ring()
		made.pull([300, 300], [300, 300])
		made.press("Delete")
		assert.isFalse(isLoop(made.first()))
		assert.deepStrictEqual(run(made), [
			[100, 100],
			[300, 100],
		])
	})
})

const on = (shapes: ReadonlyArray<Shape>, id: string) =>
	menuEntries({
		shapes,
		selection: [id],
		locked: false,
		look: false,
		choices: FIRST,
	}).find((each) => each._tag === "Item" && each.label === "Edit line")

describe("the board's menu on a line", () => {
	it("opens its points, and not a box's", () => {
		const entry: MenuEntry = {
			_tag: "Item",
			value: "Edit line",
			label: "Edit line",
			shortcut: "mod+enter",
		}
		assert.deepStrictEqual(on([line()], "l"), { ...entry, disabled: false })
		assert.deepStrictEqual(on([box], "b"), { ...entry, disabled: true })
	})
})
