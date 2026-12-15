import type { Board } from "@kira/board/Board"
import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { UndoDocToast } from "../src/doc/Moving.ts"
import { DocsSidebar } from "../src/DocsSidebar.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { BEA, world } from "./world.ts"

// SEEN by the owner: nothing on a doc's row made one inside it, or did anything to it: each was a
// trip to the doc's page. A row ends in "+" and "…", and opening a doc with none inside says so.

const seeded = () =>
	world((board: Board) => {
		board.docs.create({ id: "top", title: "Handbook", text: "" }, person(BEA, 2), "d1")
		board.docs.create(
			{ id: "mid", title: "People", text: "", home: "doc:top" },
			person(BEA, 3),
			"d2",
		)
		board.docs.create({ id: "flat", title: "Notes", text: "" }, person(BEA, 4), "d3")
	})

/** The sidebar as the app draws it: under the toasts, beside what hears their Undo. */
const App = Html.component({
	name: "App",
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		Toaster(h, {
			children: [
				DocsSidebar(h, { key: "sidebar", props: { kind: "doc", current: null } }),
				UndoDocToast(h, { key: "undo" }),
			],
		}),
})

const link = (name: string) => HtmlLocator.role("link", { name })
const button = (name: string) => HtmlLocator.role("button", { name })
const item = (name: string) => HtmlLocator.role("menuitem", { name })

describe("a doc's row in Docs' sidebar", () => {
	it("makes a doc inside it from +", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(App, {})
			yield* page.click(button("New doc inside Notes"))
			const made = board.docs.list({}).filter((doc) => doc.home === "doc:flat")
			assert.deepStrictEqual(
				made.map((doc) => doc.title),
				["Untitled"],
			)
			yield* page.expect(link("Untitled")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says there are no docs inside when one with none is opened", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(App, {})
			yield* page.expect(Locator.text("No docs inside")).toBeAbsent()
			yield* page.click(button("Unfold Notes"))
			yield* page.expect(Locator.text("No docs inside")).toExist()
			yield* page.click(button("Fold Notes"))
			yield* page.expect(Locator.text("No docs inside")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("gives the focus back to the row when nothing is chosen", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(App, {})
			yield* page.click(button("Actions for Notes"))
			yield* page.click(item("Rename…"))
			yield* page.click(button("Cancel"))
			yield* page.expect(link("Notes")).toBeFocused()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("renames it, moves it and archives it from …, with Undo where it leaves", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(App, {})
			yield* page.click(button("Actions for Notes"))
			yield* page.click(item("Rename…"))
			yield* page.type(HtmlLocator.label("Doc name"), "Minutes")
			yield* page.submit(HtmlLocator.label("Doc name"))
			yield* page.expect(link("Minutes")).toExist()

			yield* page.click(button("Actions for Minutes"))
			yield* page.click(item("Move to…"))
			yield* page.click(item("People"))
			yield* page.expect(Locator.text("Moved Minutes into People")).toExist()
			assert.strictEqual(board.docs.get("flat")?.home, "doc:mid")

			yield* page.click(button("Actions for Minutes"))
			yield* page.click(item("Archive doc"))
			yield* page.expect(link("Minutes")).toBeAbsent()
			yield* page.expect(Locator.text("Archived Minutes")).toExist()
			assert.strictEqual(board.docs.get("flat")?.archived, true)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
