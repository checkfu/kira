import { assert, describe, it } from "vitest"
import type { Shape } from "../src/ui/uicontext/components/canvas/Scene.ts"
import { keys, worked } from "./worked.ts"

// A flowchart made with the arrow keys: Mod and an arrow joins a new shape on that side, and Alt and
// an arrow goes along what joins them.

const box = (id: string, x: number, y: number, more: Partial<Shape> = {}): Shape => ({
	id,
	kind: "rect",
	name: id,
	parent: null,
	x,
	y,
	w: 120,
	h: 80,
	strokes: [{ id: "s", color: "#E03131" }],
	...more,
})

type Made = ReturnType<typeof worked>

const arrow = (made: Made, key: string, held: Partial<typeof keys>, repeat = false) =>
	made.send({ _tag: "PressedKey", key: `Arrow${key}`, repeat, ...keys, ...held })
const grow = (made: Made, key: string) => arrow(made, key, { mod: true })
const letGo = (made: Made) =>
	made.send({ _tag: "ReleasedKey", key: "Meta", shift: false, alt: false, mod: false })

const steps = (made: Made) =>
	made
		.shapes()
		.filter((each) => each.kind !== "arrow")
		.map((each) => [each.x, each.y])
const arrows = (made: Made) => made.shapes().filter((each) => each.kind === "arrow")

describe("Mod and an arrow key", () => {
	it("joins a shape like it 100 away on that side, when Mod is let go, as one step", () => {
		const made = worked([box("a", 0, 0)], "select", ["a"])
		grow(made, "Right")
		assert.strictEqual(made.shapes().length, 1)
		letGo(made)
		assert.deepStrictEqual(steps(made), [
			[0, 0],
			[220, 0],
		])
		const [joins] = arrows(made)
		const step = made.shapes().find((each) => each.x === 220 && each.kind === "rect")
		assert(step !== undefined)
		assert.strictEqual(joins?.route, "elbow")
		assert.deepInclude(joins?.from, { shape: "a", fixed: [1, 0.5] })
		assert.deepInclude(joins?.to, { shape: step.id, fixed: [0, 0.5] })
		assert.strictEqual(joins?.strokes?.[0]?.color, "#E03131")
		// the new one is picked, so the next goes on from it
		assert.deepStrictEqual(made.selection(), [step.id])
		grow(made, "Down")
		letGo(made)
		assert.deepInclude(steps(made), [220, 180])
		made.undo()
		made.undo()
		assert.strictEqual(made.shapes().length, 1)
	})

	it("adds one more beside it at each press, and starts again on another side", () => {
		const made = worked([box("a", 0, 0)], "select", ["a"])
		grow(made, "Right")
		grow(made, "Right")
		// held down, the key is one press
		arrow(made, "Right", { mod: true }, true)
		letGo(made)
		assert.deepStrictEqual(steps(made), [
			[0, 0],
			[220, -65],
			[220, 65],
		])
		const turned = worked([box("a", 0, 0)], "select", ["a"])
		grow(turned, "Right")
		grow(turned, "Up")
		letGo(turned)
		assert.deepStrictEqual(steps(turned), [
			[0, 0],
			[0, -180],
		])
	})

	it("keeps off a shape that is already there", () => {
		const made = worked([box("a", 0, 0), box("b", 220, 0)], "select", ["a"])
		grow(made, "Right")
		letGo(made)
		assert.deepStrictEqual(steps(made).at(-1), [220, 130])
	})

	it("makes nothing after Escape, and nothing from a line, a locked shape or several", () => {
		const made = worked([box("a", 0, 0)], "select", ["a"])
		grow(made, "Right")
		made.press("Escape")
		letGo(made)
		assert.strictEqual(made.shapes().length, 1)
		for (const [shapes, picked] of [
			[[box("a", 0, 0, { locked: true })], ["a"]],
			[
				[box("a", 0, 0), box("b", 400, 0)],
				["a", "b"],
			],
		] as const) {
			const none = worked(shapes, "select", picked)
			grow(none, "Right")
			letGo(none)
			assert.strictEqual(none.shapes().length, shapes.length)
		}
	})

	it("leaves a note's words behind", () => {
		const made = worked([box("a", 0, 0, { kind: "sticky", text: "Start" })], "select", ["a"])
		grow(made, "Right")
		letGo(made)
		assert.deepStrictEqual(
			made.shapes().flatMap((each) => (each.kind === "sticky" ? [each.text] : [])),
			["Start", ""],
		)
	})
})

describe("Alt and an arrow key", () => {
	it("goes along what joins the shapes, and between those that come from one", () => {
		const made = worked([box("a", 0, 0)], "select", ["a"])
		grow(made, "Right")
		grow(made, "Right")
		letGo(made)
		const [, upper, lower] = made.shapes().filter((each) => each.kind === "rect")
		assert(upper !== undefined && lower !== undefined)
		const walk = worked(made.shapes(), "select", ["a"])
		arrow(walk, "Right", { alt: true })
		assert.deepStrictEqual(walk.selection(), [upper.id])
		arrow(walk, "Down", { alt: true })
		assert.deepStrictEqual(walk.selection(), [lower.id])
		arrow(walk, "Left", { alt: true })
		assert.deepStrictEqual(walk.selection(), ["a"])
		// nothing is that way: it stays, and does not move
		arrow(walk, "Left", { alt: true })
		assert.deepStrictEqual(walk.selection(), ["a"])
		assert.deepStrictEqual(steps(walk)[0], [0, 0])
	})
})
