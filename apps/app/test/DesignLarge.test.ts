import { FIRST_PAGE } from "@kira/board/Designs"
import { person } from "@kira/board/Values"
import { Effect } from "effect"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { assert, describe, it } from "vitest"
import { File, read, seeded } from "./designFile.ts"
import { BEA } from "./world.ts"

// A design of more layers than the side can show: only the rows near what it shows are drawn, and
// the ones that are not are still found, by a name or by a text's words.

const LAYERS = 300
const canvas = HtmlLocator.role("application", { name: "Canvas" })
const find = HtmlLocator.label("Find a layer")
const name = HtmlLocator.label("Layer name")
const button = (label: string) => HtmlLocator.role("button", { name: label })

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
			name: at === 7 ? "ΚΟΣΜΟΣ" : `Row ${at}`,
			content: at === 4 ? "ΚΟΣΜΟΣ" : `Said ${at}`,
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

			yield* page.type(find, "said 3")
			yield* page.expect(HtmlLocator.role("button", { name: "Lock Row 3" })).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Row 3" }))
			yield* page.expect(HtmlLocator.label("Name")).toHaveValue("Row 3")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("moves keyboard focus to a frame outside the mounted rows and back again", async () => {
		const { board, layer } = large()
		board.designs.edit(
			"f",
			0,
			[
				{
					id: "addFar",
					_tag: "AddLayer",
					layer: "far",
					kind: "frame",
					home: { page: FIRST_PAGE },
					place: "a",
					name: "Far",
					styles: {},
				},
			],
			person(BEA, 13),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(button("Far")).toBeAbsent()
			yield* page.click(button("Card"))
			yield* page.focus(button("Card"))
			yield* page.press("n", { code: "KeyN" })
			yield* page.expect(canvas).toHaveAttribute("data-selected", "far")
			yield* page.expect(button("Far")).toBeFocused()
			yield* page.press("n", { code: "KeyN" })
			yield* page.expect(button("Card")).toBeFocused()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("reveals the selected layer for Rename even when filtered out, folded and offscreen", async () => {
		const { board, layer } = large()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.type(find, "said 3")
			yield* page.click(button("Row 3"))
			yield* page.type(find, "")
			yield* page.click(button("Collapse Card"))
			yield* page.type(find, "said 200")
			yield* page.expect(button("Row 3")).toBeAbsent()
			yield* page.expect(canvas).toHaveAttribute("data-selected", "r3")
			yield* page.focus(canvas)
			yield* page.press("r", { code: "KeyR", meta: true })
			yield* page.expect(name).toHaveValue("Row 3")
			yield* page.expect(name).toBeFocused()
			yield* page.expect(find).toHaveValue("")
			yield* page.change(name, "Heading")
			yield* page.expect(button("Heading")).toExist()
			yield* page.type(find, "said 200")
			yield* page.click(button("Row 200"))
			yield* page.type(find, "")
			yield* page.expect(name).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(read(board).find((each) => each.id === "r3")?.name, "Heading")
		assert.strictEqual(read(board).find((each) => each.id === "r200")?.name, "Row 200")
	})

	it("keeps a matching text search and focuses the selected result for Rename", async () => {
		const { layer } = large()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.type(find, "said 3")
			yield* page.click(button("Row 3"))
			yield* page.focus(canvas)
			yield* page.press("r", { code: "KeyR", ctrl: true })
			yield* page.expect(name).toHaveValue("Row 3")
			yield* page.expect(name).toBeFocused()
			yield* page.expect(find).toHaveValue("said 3")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("finds Greek prefixes in names and content and keeps the search during Rename", async () => {
		const { layer } = large()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.type(find, "ΚΟΣ")
			yield* page.expect(button("ΚΟΣΜΟΣ")).toExist()
			yield* page.click(button("Row 4"))
			yield* page.focus(canvas)
			yield* page.press("r", { code: "KeyR", ctrl: true })
			yield* page.expect(name).toHaveValue("Row 4")
			yield* page.expect(name).toBeFocused()
			yield* page.expect(find).toHaveValue("ΚΟΣ")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
