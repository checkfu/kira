import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { UndoDocToast } from "../src/doc/Moving.ts"
import { DocsPage } from "../src/DocsPage.ts"
import { DocsSidebar } from "../src/DocsSidebar.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A design or a whiteboard in the list could only be renamed, copied or put away from inside it. Its
// row's menu does all three, as the issue list's rows do.

const List = Html.component({
	name: "FileList",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		LocaleProvider(h, {
			props: { locale: "en", labels: KIRA_WORDS },
			view: () =>
				NowProvider(h, {
					key: "now",
					view: () =>
						Toaster(h, {
							children: [
								DocsPage(h, { key: "page", props: { kind: "whiteboard" } }),
								UndoDocToast(h, { key: "undo" }),
							],
						}),
				}),
		}),
})

const rowOf = (title: string) =>
	Locator.make(`the row of ${title}`, (root) =>
		Locator.elements(root).filter(
			(node) => node.attrs?.["role"] === "row" && Locator.textOf(node).includes(title),
		),
	)

const item = (name: string) => HtmlLocator.role("menuitem", { name })
const open = { clientX: 40, clientY: 40, button: 2 }

const sketched = () =>
	world((board) => {
		board.docs.create({ id: "w", kind: "whiteboard", title: "Launch sketch" }, person(BEA, 2), "k1")
		board.whiteboards.change(
			"w",
			[
				{
					_tag: "Create",
					shapes: [
						{ id: "box", kind: "rect", parent: null },
						{ id: "arrow", kind: "arrow", parent: null, start: { id: "box" } },
					],
				},
			],
			person(BEA, 3),
			"k2",
		)
	})

describe("a whiteboard row's menu", () => {
	it("offers Rename, Duplicate and Archive", async () => {
		const { layer } = sketched()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(List, {})
			yield* page.fire(rowOf("Launch sketch"), "contextmenu", open)
			for (const name of ["Rename", "Duplicate", "Archive"]) {
				yield* page.expect(item(name)).toExist()
			}
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("duplicates it: a copy named for it, with its shapes, and the first as it was", async () => {
		const { layer, board } = sketched()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(List, {})
			yield* page.fire(rowOf("Launch sketch"), "contextmenu", open)
			yield* page.click(item("Duplicate"))
			const all = board.docs.list({ kind: "whiteboard" })
			assert.strictEqual(all.length, 2)
			const copy = all.find((doc) => doc.id !== "w")
			assert.strictEqual(copy?.title, "Launch sketch copy")
			assert.deepStrictEqual(
				board.whiteboards.read(copy?.id ?? "").shapes,
				board.whiteboards.read("w").shapes,
			)
			assert.strictEqual(board.docs.get("w")?.title, "Launch sketch")
			// it says so, and Undo puts the copy away again
			yield* page.expect(Locator.text("Duplicated Launch sketch")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Undo" }))
			assert.strictEqual(board.docs.get(copy?.id ?? "")?.archived, true)
			assert.strictEqual(board.docs.get("w")?.archived, false)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("puts it away", async () => {
		const { layer, board } = sketched()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(List, {})
			yield* page.fire(rowOf("Launch sketch"), "contextmenu", open)
			yield* page.click(item("Archive"))
			assert.strictEqual(board.docs.get("w")?.archived, true)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("renames it from a dialog that starts with its name", async () => {
		const { layer, board } = sketched()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(List, {})
			yield* page.fire(rowOf("Launch sketch"), "contextmenu", open)
			yield* page.click(item("Rename"))
			const name = HtmlLocator.label("Name")
			yield* page.expect(name).toHaveValue("Launch sketch")
			yield* page.type(name, "Launch plan")
			yield* page.click(HtmlLocator.role("button", { name: "Rename" }))
			assert.strictEqual(board.docs.get("w")?.title, "Launch plan")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("a whiteboard in the sidebar", () => {
	const Side = Html.component({
		name: "Side",
		model: Schema.Struct({}),
		message: Schema.Never,
	}).make({
		init: () => ({}),
		update: ($) => $.model,
		view: (h) =>
			Toaster(h, {
				children: [
					DocsSidebar(h, { key: "sidebar", props: { kind: "whiteboard", current: null } }),
				],
			}),
	})

	it("has a menu of Rename, Duplicate and Archive at the end of its row, and copies from it", async () => {
		const { layer, board } = sketched()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Side, {})
			yield* page.click(HtmlLocator.role("button", { name: "Actions for Launch sketch" }))
			for (const name of ["Rename", "Duplicate", "Archive"]) {
				yield* page.expect(item(name)).toExist()
			}
			yield* page.click(item("Duplicate"))
			assert.deepStrictEqual(
				board.docs
					.list({ kind: "whiteboard" })
					.map((doc) => doc.title)
					.toSorted(),
				["Launch sketch", "Launch sketch copy"],
			)
			yield* page.expect(Locator.text("Duplicated Launch sketch")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
