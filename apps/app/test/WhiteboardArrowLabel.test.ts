import { assert, describe, it } from "vitest"
import { arrowLabel } from "../src/ui/uicontext/components/canvas/ArrowLabel.ts"
import { sceneToSvg } from "../src/ui/uicontext/components/canvas/Export.ts"
import { textWidth } from "../src/ui/uicontext/components/canvas/Measure.ts"
import type { Shape } from "../src/ui/uicontext/components/canvas/Scene.ts"
import { worked } from "./worked.ts"

// The words on an arrow: the line is left out where they are, and they keep to a share of it.

const arrow = (text: string, more: Partial<Shape> = {}): Shape => ({
	id: "a",
	kind: "arrow",
	name: "Arrow",
	parent: null,
	x: 0,
	y: 0,
	w: 400,
	h: 0,
	from: { x: 0, y: 0 },
	to: { x: 400, y: 0 },
	route: "straight",
	text,
	...more,
})

const words = "sends the order to the kitchen and then waits for the answer"
const font = { family: "Inter", size: 16, weight: 400, letterSpacing: 0 }

const on = (length: number, text: string, more: Partial<Shape> = {}) =>
	arrowLabel(
		arrow(text, more),
		{ a: { x: 0, y: 0 }, b: { x: length, y: 0 }, via: undefined },
		{ x: length / 2, y: 0 },
		text,
	)

describe("the words on an arrow", () => {
	it("go on to another line at 70% of its length", () => {
		const long = on(400, words)
		assert.isAbove(long.lines.length, 1)
		assert.isTrue(long.lines.every((line) => textWidth(line, font) <= 280))
		assert.strictEqual(long.lines.join(" "), words)
		assert.deepStrictEqual(on(2000, words).lines, [words])
		assert.deepStrictEqual(on(2000, "one\ntwo").lines, ["one", "two"])
	})

	it("keep each word whole on a short arrow", () => {
		assert.deepStrictEqual(on(30, "sends the order").lines, ["sends", "the", "order"])
	})

	it("count the whole way of one that turns", () => {
		const bent = arrowLabel(
			arrow(words),
			{ a: { x: 0, y: 0 }, b: { x: 10, y: 0 }, via: [{ x: 5, y: 1000 }] },
			{ x: 5, y: 500 },
			words,
		)
		assert.deepStrictEqual(bent.lines, [words])
	})

	it("sit in the middle, with the line cut there and nothing painted", () => {
		const label = on(400, "yes")
		assert.closeTo(label.x + label.w / 2, 200, 0.001)
		assert.closeTo(label.y + label.h / 2, 0, 0.001)
		const svg = sceneToSvg([arrow("yes")], { sketch: true, background: null })?.svg ?? ""
		assert.notInclude(svg, "<rect")
		assert.include(svg, `<clipPath id="cut-0"><path d="${label.rest}"/></clipPath>`)
		assert.strictEqual(svg.split('clip-path="url(#cut-0)"').length, 2)
		// an arrow with no words is whole
		assert.notInclude(
			sceneToSvg([arrow("")], { sketch: true, background: null })?.svg ?? "",
			"clip",
		)
	})

	it("are in the board's font and size, as other words on it, unless the arrow has its own", () => {
		// SEEN in a browser: they were in the app's plain font, while the panel showed the hand's
		const written = (shape: Shape) => {
			const made = worked([shape], "select", ["a"], { font: "Hand, cursive", fontSize: 28 })
			made.doubled([100, 0], "a")
			made.type("yes")
			return made.first()
		}
		const first = written(arrow(""))
		assert.strictEqual(first.text, "yes")
		assert.strictEqual(first.font?.family, "Hand, cursive")
		assert.strictEqual(first.font?.size, 28)
		const own = { ...font, lineHeight: 1.25, align: "center" as const }
		assert.deepStrictEqual(written(arrow("", { font: own })).font, own)
		// words already there keep the look they were drawn with
		assert.isUndefined(written(arrow("no")).font)
	})
})
