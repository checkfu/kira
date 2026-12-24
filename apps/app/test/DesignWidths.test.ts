import { checkStyle } from "@kira/board/Canvas"
import { FIRST_PAGE } from "@kira/board/Designs"
import { person } from "@kira/board/Values"
import { Effect } from "effect"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { assert, describe, it } from "vitest"
import { duplicatesOf } from "../src/design/Copies.ts"
import { keyedAt, seenAt } from "../src/design/LayerWidths.ts"
import { File, read, seeded } from "./designFile.ts"
import { BEA } from "./world.ts"

const wide = () => {
	const { board, layer } = seeded()
	board.designs.edit(
		"f",
		0,
		[
			{
				id: "w1",
				_tag: "AddLayer",
				layer: "prices",
				kind: "frame",
				home: { page: FIRST_PAGE },
				place: "w",
				name: "Prices",
				styles: { width: "1280px", height: "400px" },
			},
			{
				id: "w2",
				_tag: "AddLayer",
				layer: "grid",
				kind: "frame",
				home: { parent: "prices" },
				place: "a",
				name: "Columns",
				styles: { display: "flex", "row-gap": "8px", "wide-md:row-gap": "24px" },
			},
		],
		person(BEA, 12),
	)
	const layerOf = (id: string) => read(board).find((each) => each.id === id) ?? assert.fail(id)
	return { board, layer, layerOf }
}

describe("styling a design at a width", () => {
	it("keeps what is set at a breakpoint for it, and what is set at none where it is seen", async () => {
		const { layer, layerOf } = wide()
		const show = HtmlLocator.label("Show at width")
		const opacity = HtmlLocator.label("Opacity")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Columns" }))
			yield* page.change(show, "from:lg")
			yield* page.change(opacity, "50")
			yield* page.expect(opacity).toHaveValue("50")
			// at its own width it is seen as from lg, and changes there
			yield* page.change(show, "")
			yield* page.change(opacity, "70")
			// on a phone it says nothing yet
			yield* page.change(show, "390")
			yield* page.expect(opacity).toHaveValue("")
			yield* page.change(opacity, "90")
			yield* page.change(show, "from:lg")
			yield* page.expect(opacity).toHaveValue("70")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepInclude(layerOf("grid").styles, { opacity: "0.9", "wide-lg:opacity": "0.7" })
		assert.strictEqual(layerOf("prices").styles["width"], "1280px")
	})

	it("lists what a layer changes from a width, and takes one back", async () => {
		const { layer, layerOf } = wide()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Columns" }))
			yield* page.click(HtmlLocator.role("button", { name: "Reset row-gap from md" }))
			yield* page
				.expect(HtmlLocator.role("button", { name: "Reset row-gap from md" }))
				.toHaveCount(0)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(layerOf("grid").styles["wide-md:row-gap"], undefined)
		assert.strictEqual(layerOf("grid").styles["row-gap"], "8px")
	})

	it("takes a frame's own size as its own, wherever it is shown", async () => {
		const { layer, layerOf } = wide()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Prices" }))
			yield* page.change(HtmlLocator.label("Show at width"), "from:md")
			yield* page.change(HtmlLocator.label("Width", { exact: true }), "900")
			yield* page.expect(HtmlLocator.label("Width", { exact: true })).toHaveValue("900")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(layerOf("prices").styles["width"], "900px")
	})

	it("says how it is at rest where a wider look takes something off", () => {
		const { layerOf } = wide()
		const layers = [layerOf("prices"), layerOf("grid")]
		const off = (prop: string) =>
			keyedAt([{ _tag: "SetStyle", layer: "grid", prop, value: null }], layers, [], {
				frame: "prices",
				width: 1024,
				from: "lg",
			})
		for (const prop of ["display", "row-gap"]) {
			const [change] = off(prop)
			assert(change?._tag === "SetStyle" && change.value !== null)
			assert.strictEqual(change.prop, `wide-lg:${prop}`)
			assert.isTrue(checkStyle(change.prop, change.value))
		}
		// what it never said is only not said
		assert.deepInclude(off("opacity")[0], { value: null })
	})

	it("copies a layer with its narrowest look, not the one it is seen with", () => {
		const { layerOf } = wide()
		const layers = [layerOf("prices"), layerOf("grid")]
		assert.strictEqual(seenAt(layers, [])[1]?.styles["row-gap"], "24px")
		const { changes } = duplicatesOf(layers, [layerOf("grid")], "copy")
		assert.deepInclude(changes.find((each) => each._tag === "AddLayer")?.styles ?? {}, {
			"row-gap": "8px",
			"wide-md:row-gap": "24px",
		})
	})
})
