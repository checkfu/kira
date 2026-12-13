import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { describe, it } from "vitest"
import { DocsSidebar } from "../src/DocsSidebar.ts"
import { BEA, world } from "./world.ts"

// Docs' sidebar on a real board in memory: a doc with docs inside folds them away, and the
// doc that is open is never folded out of sight.

const nested = () =>
	world((board) => {
		board.docs.create({ id: "top", title: "Handbook", text: "" }, person(BEA, 2), "d1")
		board.docs.create(
			{ id: "mid", title: "People", text: "", home: "doc:top" },
			person(BEA, 3),
			"d2",
		)
		board.docs.create(
			{ id: "leaf", title: "Time off", text: "", home: "doc:mid" },
			person(BEA, 4),
			"d3",
		)
		board.docs.create({ id: "flat", title: "Notes", text: "" }, person(BEA, 5), "d4")
	})

/** The sidebar under a page that opens one doc, then another. */
const Opening = Html.component({
	name: "Opening",
	model: Schema.Struct({ current: Schema.String }),
	message: Schema.Struct({ current: Schema.String }),
}).make({
	init: () => ({ current: "leaf" }),
	update: ($, { current }) => $.evolve({ current }),
	view: (h, { current }) =>
		h.div.children(
			h.button.attrs({ type: "button" }).on("click", { current: "mid" }).children("Open People"),
			DocsSidebar(h, { key: "sidebar", props: { kind: "doc", current } }),
		),
})

const link = (name: string) => HtmlLocator.role("link", { name })

describe("Docs' sidebar", () => {
	it("folds a doc's docs away and back, and only a doc with docs inside offers it", async () => {
		const { layer } = nested()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(DocsSidebar, { kind: "doc", current: null })
			yield* TestHost.settle
			yield* page.expect(link("Time off")).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Fold Notes" })).toBeAbsent()
			const fold = HtmlLocator.role("button", { name: "Fold Handbook" })
			yield* page.expect(fold).toHaveAttribute("aria-expanded", "true")
			yield* page.click(fold)
			// everything inside goes, however deep; the doc itself stays
			yield* page.expect(link("People")).toBeAbsent()
			yield* page.expect(link("Time off")).toBeAbsent()
			yield* page.expect(link("Handbook")).toExist()
			const unfold = HtmlLocator.role("button", { name: "Unfold Handbook" })
			yield* page.expect(unfold).toHaveAttribute("aria-expanded", "false")
			yield* page.click(unfold)
			yield* page.expect(link("Time off")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("folds the open doc away when asked, and opens a fold to show a doc opened inside it", async () => {
		const { layer } = nested()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Opening, {})
			yield* TestHost.settle
			yield* page.click(HtmlLocator.role("button", { name: "Fold Handbook" }))
			yield* page.expect(link("Time off")).toBeAbsent()
			// folded from one page, then a doc inside it opened: the fold opens to show it
			yield* page.click(HtmlLocator.role("button", { name: "Open People" }))
			yield* page.expect(link("People")).toHaveAttribute("aria-current", "page")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
