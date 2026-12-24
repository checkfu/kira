import { person } from "@kira/board/Values"
import { Effect } from "effect"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { keyedIn } from "../src/design/LayerStates.ts"
import { Track } from "../src/design/StageTrack.ts"
import { File, read, seeded } from "./designFile.ts"
import { BEA } from "./world.ts"

describe("how a layer goes into its states", () => {
	it("is set in the inspector for every state at once, and the canvas stays still", async () => {
		const { board, layer } = seeded()
		board.designs.edit(
			"f",
			0,
			[
				{
					id: "o3",
					_tag: "SetToken",
					token: "ease-soft",
					value: "cubic-bezier(0.2, 0, 0, 1)",
				},
			],
			person(BEA, 5),
		)
		const held = () => read(board).find((each) => each.id === "card")?.styles ?? {}
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.mounted(Track, { _tag: "PressedLayer", layer: "card", shift: false })
			yield* page.click(HtmlLocator.role("button", { name: "Add transition" }))
			assert.include(held(), {
				"transition-property": "all",
				"transition-duration": "150ms",
				"transition-timing-function": "ease-out",
			})
			yield* page.change(HtmlLocator.label("Duration"), "0.3s")
			assert.include(held(), { "transition-duration": "0.3s" })
			// still, though its other styles are drawn: the first finds what the second does not
			const drawn = (style: RegExp) =>
				page.expect(
					Locator.attr("data-layer", "card").pipe(Locator.and(Locator.attr("style", style))),
				)
			yield* drawn(/background-color/u).toExist()
			yield* drawn(/transition/u).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("is not kept for one state, or it would ease in and snap back", () => {
		assert.deepStrictEqual(keyedIn("hover", ["transition-duration", "opacity"]), [
			"transition-duration",
			"hover:opacity",
		])
	})
})
