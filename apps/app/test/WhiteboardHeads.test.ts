import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { boardShapes } from "../src/ui/uicontext/components/canvas/BoardPaste.ts"
import { sceneToSvg } from "../src/ui/uicontext/components/canvas/Export.ts"
import { headedLine, headOf } from "../src/ui/uicontext/components/canvas/Heads.ts"
import { ArrowHead } from "../src/ui/uicontext/components/canvas/Scene.ts"
import type { Shape } from "../src/ui/uicontext/components/canvas/Scene.ts"
import { HeadPicker } from "../src/ui/uicontext/components/whiteboard/HeadPicker.ts"
import { world } from "./world.ts"

// What an arrow ends in: every head, at every width, on the board and in a picture of it.

const all = ArrowHead.literals.filter((head) => head !== "none")

const arrow = (more: Partial<Shape> = {}): Shape => ({
	id: "a",
	kind: "arrow",
	name: "Arrow",
	parent: null,
	x: 0,
	y: 0,
	w: 200,
	h: 0,
	from: { x: 0, y: 0 },
	to: { x: 200, y: 0 },
	route: "straight",
	...more,
})

describe("an arrow's heads", () => {
	it("are all drawn at each width and each hand, in a picture too", () => {
		for (const head of all) {
			for (const strokeWidth of [1, 2, 4]) {
				for (const roughness of [0, 1, 2] as const) {
					const svg =
						sceneToSvg([arrow({ startHead: "none", endHead: head, strokeWidth, roughness })], {
							sketch: true,
							background: null,
						})?.svg ?? ""
					const drawn = headOf(head, { x: 0, y: 0 }, { x: 200, y: 0 }, strokeWidth)
					assert.notInclude(drawn.d, "NaN")
					assert.include(svg, `d="${drawn.d}"`, `${head} at ${strokeWidth}`)
				}
			}
		}
	})

	it("have the line stop where one is seen through, and reach one that is not", () => {
		const ends = (head: ArrowHead) =>
			headedLine(
				arrow({ startHead: head, endHead: head }),
				{ x: 0, y: 0 },
				{ x: 200, y: 0 },
				undefined,
				2,
			).ink
		for (const head of ["arrow", "triangle", "dot", "diamond", "bar", "many"] as const) {
			assert.deepStrictEqual([ends(head).a.x, ends(head).b.x], [0, 200], head)
		}
		for (const head of [
			"triangle-outline",
			"circle-outline",
			"diamond-outline",
			"zero-or-many",
		] as const) {
			const { a, b } = ends(head)
			assert.isAbove(a.x, 5, head)
			assert.closeTo(a.x, 200 - b.x, 0.001, head)
		}
	})

	it("leave an elbow's corners where they were", () => {
		const elbow = arrow({ route: "elbow", h: 95, endHead: "triangle-outline" })
		const { path, ink } = headedLine(elbow, { x: 0, y: 0 }, { x: 100, y: 95 }, undefined, 2)
		assert.deepStrictEqual(ink.via, [path.after, path.before])
		assert.strictEqual(ink.b.y, 95)
		assert.isBelow(ink.b.x, 100)
	})

	it("come over from another whiteboard by both of their names", () => {
		const pasted = (startArrowhead: string, endArrowhead: string) => {
			const text = JSON.stringify({
				type: "board/clipboard",
				elements: [
					{
						id: "a",
						type: "arrow",
						x: 0,
						y: 0,
						width: 100,
						height: 0,
						points: [
							[0, 0],
							[100, 0],
						],
						startArrowhead,
						endArrowhead,
					},
				],
			})
			const shape = boardShapes(text)?.[0]
			return [shape?.startHead, shape?.endHead]
		}
		assert.deepStrictEqual(pasted("triangle_outline", "circle_outline"), [
			"triangle-outline",
			"circle-outline",
		])
		assert.deepStrictEqual(pasted("crowfoot_one_or_many", "cardinality_zero_or_one"), [
			"one-or-many",
			"zero-or-one",
		])
		assert.deepStrictEqual(pasted("circle", "diamond"), ["dot", "diamond"])
	})
})

describe("the list of heads", () => {
	it("opens from the one it has, names each, and closes on the one picked", async () => {
		const { layer } = world(() => {})
		const picked: Array<ArrowHead> = []
		const Picker = Html.component({
			name: "Picker",
			model: Schema.Struct({}),
			message: Schema.TaggedStruct("None", {}),
		}).make({
			init: () => ({}),
			update: ($) => $.model,
			view: (h) =>
				HeadPicker(h, {
					key: "end",
					props: { end: "end", value: "arrow" },
					onEmit: ({ head }) => {
						picked.push(head)
						return undefined
					},
				}),
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Picker, {})
			yield* page.click(HtmlLocator.role("button", { name: "End: Arrow" }))
			yield* TestHost.settle
			const within = (name: string) =>
				Locator.inside(HtmlLocator.role("group", { name }), HtmlLocator.role("button", {}))
			yield* page.expect(within("Arrowheads")).toHaveCount(9)
			yield* page.expect(within("How many")).toHaveCount(6)
			yield* page.click(HtmlLocator.role("button", { name: "Diamond (outline)" }))
			yield* TestHost.settle
			assert.deepStrictEqual(picked, ["diamond-outline"])
			yield* page.expect(within("Arrowheads")).toHaveCount(0)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
