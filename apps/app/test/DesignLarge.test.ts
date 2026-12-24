import { FIRST_PAGE } from "@kira/board/Designs"
import { person } from "@kira/board/Values"
import { Effect } from "effect"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { describe, it } from "vitest"
import { File, seeded } from "./designFile.ts"
import { BEA } from "./world.ts"

// A design of more layers than the side can show: only the rows near what it shows are drawn, and
// the ones that are not are still found, by a name or by a text's words.

const LAYERS = 300

const large = () => {
	const { board, layer } = seeded()
	board.designs.edit(
		"f",
		0,
		Array.from({ length: LAYERS }, (_, at) => ({
			id: `r${at}`,
			_tag: "AddLayer" as const,
			layer: `r${at}`,
			kind: "text",
			home: { parent: "card" },
			place: `x${String(at).padStart(3, "0")}`,
			name: `Row ${at}`,
			content: `Said ${at}`,
			styles: {},
		})),
		person(BEA, 12),
	)
	return { board, layer }
}

describe("the layers of a large design", () => {
	it("draws the rows first in sight and no others, and finds the rest", async () => {
		const { layer } = large()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			const locks = HtmlLocator.role("button", { name: /^Lock / })
			// the last place is in front, so its row is first
			yield* page.expect(HtmlLocator.role("button", { name: `Lock Row ${LAYERS - 1}` })).toExist()
			yield* page.expect(locks).toHaveCount(60)
			yield* page.expect(HtmlLocator.role("button", { name: "Lock Row 3" })).toHaveCount(0)

			const find = HtmlLocator.label("Find a layer")
			yield* page.type(find, "said 3")
			yield* page.expect(HtmlLocator.role("button", { name: "Lock Row 3" })).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Row 3" }))
			yield* page.expect(HtmlLocator.label("Name")).toHaveValue("Row 3")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
