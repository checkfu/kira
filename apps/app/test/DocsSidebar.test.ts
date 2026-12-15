import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { describe, it } from "vitest"
import { DocsSidebar } from "../src/DocsSidebar.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { BEA, world } from "./world.ts"

// Docs' sidebar on a real board in memory: a doc with docs inside folds them away, and the
// doc that is open is never folded out of sight.
//
// SEEN: by keys, the docs were a Tab apart and no closer: the arrow keys did nothing in the list.
// Down and Up go to the doc drawn below and above, Home and End to the first and the last.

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

/** The sidebar as the app draws it: under the toasts, where a move's Undo is. */
const Docs = Html.component({
	name: "Docs",
	props: Schema.Struct({
		kind: Schema.Literals(["doc", "design", "whiteboard"]),
		current: Schema.NullOr(Schema.String),
	}),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => Toaster(h, { children: [DocsSidebar(h, { key: "sidebar", props: h.props })] }),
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
			Docs(h, { key: "sidebar", props: { kind: "doc", current } }),
		),
})

const link = (name: string) => HtmlLocator.role("link", { name })

/** The nested docs, a project with a doc of its own under them, and a table. */
const withProject = () =>
	world((board) => {
		board.docs.create({ id: "top", title: "Handbook", text: "" }, person(BEA, 2), "d1")
		board.docs.create(
			{ id: "mid", title: "People", text: "", home: "doc:top" },
			person(BEA, 3),
			"d2",
		)
		board.docs.create({ id: "flat", title: "Notes", text: "" }, person(BEA, 4), "d3")
		board.projects.create({ id: "p1", title: "Launch" }, person(BEA, 1), "p1")
		board.docs.create({ id: "plan", title: "Plan", text: "", project: "p1" }, person(BEA, 5), "d4")
		board.tables.create({ id: "t1", title: "Budget" }, person(BEA, 6), "t1")
	})

describe("Docs' sidebar", () => {
	// SEEN on a phone: a table made from the drawer left the drawer open over it, as the page's
	// name field only takes the caret once the table has read its rows. The drawer closes for a
	// link, and for a press in what says it opens a page of its own
	it("marks New's menu as making a page, so the phone's drawer closes as the page opens", async () => {
		const { layer } = nested()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Opening, {})
			yield* page.click(HtmlLocator.role("button", { name: "New" }))
			yield* page.expect(HtmlLocator.role("menu")).toHaveAttribute("data-opens-page", "")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
	it("folds a doc's docs away and back, and only a doc with docs inside offers it", async () => {
		const { layer } = nested()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Docs, { kind: "doc", current: null })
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

	it("moves between the docs and tables with the arrow keys, in the order they are drawn", async () => {
		const { layer } = withProject()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Docs, { kind: "doc", current: null })
			yield* TestHost.settle
			yield* page.focus(link("Handbook"))
			// into the doc inside it, out to the next doc, a table, and on under the project's name
			yield* page.press("ArrowDown")
			yield* page.expect(link("People")).toBeFocused()
			yield* page.press("ArrowDown")
			yield* page.expect(link("Notes")).toBeFocused()
			yield* page.press("ArrowDown")
			yield* page.expect(link("Budget")).toBeFocused()
			yield* page.press("ArrowDown")
			yield* page.expect(link("Plan")).toBeFocused()
			// the last row: the key is left to the page
			yield* page.press("ArrowDown")
			yield* page.expectIgnored()
			yield* page.expect(link("Plan")).toBeFocused()
			yield* page.press("ArrowUp")
			yield* page.expect(link("Budget")).toBeFocused()
			yield* page.press("Home")
			yield* page.expect(link("Handbook")).toBeFocused()
			yield* page.press("ArrowUp")
			yield* page.expectIgnored()
			yield* page.press("End")
			yield* page.expect(link("Plan")).toBeFocused()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("passes over the docs a fold hides, and leaves an arrow held with another key alone", async () => {
		const { layer } = withProject()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Docs, { kind: "doc", current: null })
			yield* TestHost.settle
			yield* page.click(HtmlLocator.role("button", { name: "Fold Handbook" }))
			yield* page.expect(link("People")).toBeAbsent()
			yield* page.focus(link("Handbook"))
			yield* page.press("ArrowDown")
			yield* page.expect(link("Notes")).toBeFocused()
			yield* page.press("ArrowUp")
			yield* page.expect(link("Handbook")).toBeFocused()
			// Shift, Alt and the rest keep what the browser does with them
			yield* page.press("ArrowDown", { shift: true })
			yield* page.expectIgnored()
			yield* page.press("ArrowDown", { alt: true })
			yield* page.expectIgnored()
			yield* page.expect(link("Handbook")).toBeFocused()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("moves between design files the same way: they are listed by this sidebar too", async () => {
		const { layer } = world((board) => {
			board.docs.create(
				{ id: "a", kind: "design", title: "Poster", text: "" },
				person(BEA, 2),
				"d1",
			)
			board.docs.create({ id: "b", kind: "design", title: "Logo", text: "" }, person(BEA, 3), "d2")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Docs, { kind: "design", current: null })
			yield* TestHost.settle
			// a flat list of files puts the one changed last first: Logo was made after Poster
			yield* page.focus(link("Logo"))
			yield* page.press("ArrowDown")
			yield* page.expect(link("Poster")).toBeFocused()
			yield* page.press("ArrowUp")
			yield* page.expect(link("Logo")).toBeFocused()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
