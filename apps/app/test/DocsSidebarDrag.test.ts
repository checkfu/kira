import type { Board } from "@kira/board/Board"
import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { assert, describe, it } from "vitest"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { aimedAt, NOWHERE, UndoDocToast } from "../src/doc/Moving.ts"
import { DocRowDrag, DocsSidebar, DocsSidebarMessage } from "../src/DocsSidebar.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { BEA, world } from "./world.ts"

// SEEN by the owner: a doc could not be dragged in the sidebar, and nothing there said how one
// goes inside another. A doc's row is dragged onto another's middle to go inside it, and near its
// edge to go to its level.

const make = (
	board: Board,
	id: string,
	title: string,
	at: number,
	more: { readonly home?: string; readonly project?: string } = {},
) => board.docs.create({ id, title, text: "", ...more }, person(BEA, at), `make:${id}`)

/** Handbook holds People, which holds Time off; Notes is beside Handbook; Plan is in Launch. */
const seeded = () =>
	world((board) => {
		board.projects.create({ id: "p1", title: "Launch" }, person(BEA, 1), "p1")
		make(board, "top", "Handbook", 2)
		make(board, "mid", "People", 3, { home: "doc:top" })
		make(board, "leaf", "Time off", 4, { home: "doc:mid" })
		make(board, "flat", "Notes", 5)
		make(board, "plan", "Plan", 6, { project: "p1" })
	})

/** The sidebar as the app draws it: under the toasts, beside what hears a move's Undo. */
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

const ROW = 30
const INSIDE = 15
const TOP_EDGE = 2
const BOTTOM_EDGE = 28
const over = (item: string, into: string, y: number) => ({ item, into, y, height: ROW })
const link = (name: string) => HtmlLocator.role("link", { name })
/** Where a doc sits, and its project, as the board has them. */
const at = (board: Board, id: string) => {
	const doc = board.docs.get(id)
	return [doc?.home, doc?.project]
}

/** What says where letting go would put the dragged doc: on a row, or on a level's rows. */
const marked = (how: "inside" | "level") => Locator.attr("data-drop", how)

describe("dragging a doc in Docs' sidebar", () => {
	it("goes inside the doc it is let go on the middle of, and says so as it is dragged", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(App, {})
			yield* page.mounted(DocRowDrag, DocsSidebarMessage.PickedUp({ id: "flat" }))
			yield* page.expect(marked("inside")).toBeAbsent()
			yield* page.mounted(DocRowDrag, DocsSidebarMessage.DraggedOver(over("flat", "top", INSIDE)))
			yield* page.expect(marked("inside")).toHaveText(/Handbook/u)
			yield* page.mounted(DocRowDrag, DocsSidebarMessage.DroppedOn(over("flat", "top", INSIDE)))
			yield* page.expect(marked("inside")).toBeAbsent()
			yield* page.expect(Locator.text("Moved Notes into Handbook")).toExist()
			assert.strictEqual(board.docs.get("flat")?.home, "doc:top")
			// and Undo on what it says puts it back
			yield* page.click(HtmlLocator.role("button", { name: "Undo" }))
			assert.strictEqual(board.docs.get("flat")?.home, null)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("goes to a row's level near its edge, and marks the level, as docs keep no order", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(App, {})
			yield* page.mounted(DocRowDrag, DocsSidebarMessage.PickedUp({ id: "leaf" }))
			// beside People is inside Handbook: the doc it would be in is what is marked
			yield* page.mounted(DocRowDrag, DocsSidebarMessage.DraggedOver(over("leaf", "mid", TOP_EDGE)))
			yield* page.expect(marked("inside")).toHaveText(/Handbook/u)
			yield* page.mounted(
				DocRowDrag,
				DocsSidebarMessage.DraggedOver(over("leaf", "flat", BOTTOM_EDGE)),
			)
			yield* page.expect(marked("inside")).toBeAbsent()
			yield* page.expect(marked("level")).toHaveText(/Notes/u)
			yield* page.mounted(
				DocRowDrag,
				DocsSidebarMessage.DroppedOn(over("leaf", "flat", BOTTOM_EDGE)),
			)
			yield* page.expect(Locator.text("Moved Time off to the top")).toExist()
			assert.strictEqual(board.docs.get("leaf")?.home, null)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("takes a doc into a project's top and out of it, and one Undo puts back both", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(App, {})
			yield* page.mounted(DocRowDrag, DocsSidebarMessage.DroppedOn(over("leaf", "plan", TOP_EDGE)))
			yield* page.expect(Locator.text("Moved Time off to the top of Launch")).toExist()
			assert.deepStrictEqual(at(board, "leaf"), [null, "p1"])
			yield* page.mounted(DocRowDrag, DocsSidebarMessage.DroppedOn(over("plan", "flat", INSIDE)))
			assert.deepStrictEqual(at(board, "plan"), ["doc:flat", null])
			yield* page.click(HtmlLocator.role("button", { name: "Undo" }))
			assert.deepStrictEqual(at(board, "plan"), [null, "p1"])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("opens a folded doc to show what went inside it", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(App, {})
			yield* page.click(HtmlLocator.role("button", { name: "Fold Handbook" }))
			yield* page.expect(link("People")).toBeAbsent()
			yield* page.mounted(DocRowDrag, DocsSidebarMessage.DroppedOn(over("flat", "top", INSIDE)))
			yield* page.expect(link("People")).toExist()
			yield* page.expect(link("Notes")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("refuses a doc inside its own before anything is sent, and says why", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(App, {})
			const before = board.pulse()
			yield* page.mounted(DocRowDrag, DocsSidebarMessage.PickedUp({ id: "top" }))
			yield* page.mounted(DocRowDrag, DocsSidebarMessage.DraggedOver(over("top", "leaf", INSIDE)))
			yield* page.expect(marked("inside")).toBeAbsent()
			yield* page.mounted(DocRowDrag, DocsSidebarMessage.DroppedOn(over("top", "leaf", INSIDE)))
			yield* page.expect(Locator.text("A doc can't go inside itself or a doc inside it.")).toExist()
			assert.strictEqual(board.pulse(), before)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

/** The docs as the sidebar reads them. */
const listed = (board: Board) => board.docs.list({})

describe("where a drop puts a doc", () => {
	it("is nowhere on its own row, or where it already is", () => {
		const docs = listed(seeded().board)
		assert.deepStrictEqual(aimedAt(docs, "flat", over("flat", "flat", INSIDE)), NOWHERE)
		assert.deepStrictEqual(aimedAt(docs, "mid", over("mid", "top", INSIDE)), NOWHERE)
		assert.deepStrictEqual(aimedAt(docs, "flat", over("flat", "top", TOP_EDGE)), NOWHERE)
	})

	it("is refused past five levels, counting the docs the moved one holds", () => {
		const { board } = seeded()
		make(board, "four", "Four", 7, { home: "doc:leaf" })
		make(board, "pair", "Pair", 8)
		make(board, "half", "Half", 9, { home: "doc:pair" })
		const docs = listed(board)
		// Notes alone is the fifth level; Pair with Half inside it would be the fifth and sixth
		assert.strictEqual(aimedAt(docs, "flat", over("flat", "four", INSIDE))._tag, "To")
		assert.deepStrictEqual(aimedAt(docs, "pair", over("pair", "four", INSIDE)), {
			_tag: "Refused",
			why: "Docs nest 5 levels at most.",
		})
		assert.strictEqual(aimedAt(docs, "pair", over("pair", "leaf", INSIDE))._tag, "To")
	})
})
