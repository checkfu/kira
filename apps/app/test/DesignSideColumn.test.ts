import { FIRST_PAGE } from "@kira/board/Designs"
import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import type { Play, TestHost } from "effect/ui/testing"
import { describe, expect, it } from "vitest"
import { DesignPage } from "../src/design/DesignPage.ts"
import { HearOpenRow, INSIDE, LISTED, up } from "../src/design/SideLevel.ts"
import { SegmentedControl } from "../src/ui/uicontext/components/SegmentedControl.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A design is one sidebar like every page's: its pages and layers are in the frame's column, with a
// way back to the list of designs in that same column, and no second panel in the page.

const File = Html.component({
	name: "File",
	model: Schema.Struct({}),
	message: StageMessage,
	props: Schema.Struct({ id: Schema.String }),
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
								DesignPage(h, {
									key: `page:${h.props.id}`,
									props: { id: h.props.id, framed: true },
									slots: {
										rail: h.div.children(
											h.a.attrs({ href: "/", "aria-label": "Home" }).children("H"),
										),
										list: h.nav
											.attrs({ "aria-label": "All designs" })
											.children(
												h.a
													.attrs({ href: "/designs/f", "aria-current": "page" })
													.children("Home screen"),
												h.a.attrs({ href: "/designs/g" }).children("Another design"),
											),
									},
								}),
							],
						}),
				}),
		}),
})

const seeded = () =>
	world((board) => {
		for (const id of ["f", "g"]) {
			board.docs.create(
				{ id, kind: "design", title: id === "f" ? "Home screen" : "Another design" },
				person(BEA, 2),
				`k-${id}`,
			)
			board.designs.edit(
				id,
				0,
				[
					{
						id: `o-${id}`,
						_tag: "AddLayer",
						layer: `card-${id}`,
						kind: "frame",
						home: { page: FIRST_PAGE },
						place: "i",
						name: id === "f" ? "Card" : "Other card",
					},
				],
				person(BEA, 4),
			)
		}
	})

const sidebar = Locator.attr("data-shell-region", "sidebar")
const main = Locator.attr("data-shell-region", "main")
// the column is a popover while a phone's drawer: out of the page's roles until it is open, so what
// is in it is found by its names
const layers = Locator.attr("aria-label", "Pages and layers")
const layersInSidebar = layers.pipe(Locator.inside(sidebar))
const layersInPage = layers.pipe(Locator.inside(main))
const row = Locator.attr("data-row", "card-f").pipe(Locator.inside(sidebar))
const toList = Locator.attr("aria-label", "Show all designs").pipe(Locator.inside(sidebar))
const list = Locator.attr("aria-label", "All designs").pipe(Locator.inside(sidebar))
const openRow = Locator.attr("aria-current", "page").pipe(Locator.inside(list))
const name = Locator.text("Home screen", { exact: true }).pipe(Locator.inside(sidebar))
const tools = HtmlLocator.role("toolbar", { name: "Tools" })
const hide = HtmlLocator.role("button", { name: "Hide designs" })

const onPage = (
	work: (
		page: Effect.Success<ReturnType<typeof start>>,
	) => Effect.Effect<void, Play.StepError, TestHost.TestHost>,
) =>
	Effect.gen(function* () {
		const page = yield* start()
		yield* work(page)
	}).pipe(Effect.scoped, Effect.provide(seeded().layer), Effect.runPromise)
const start = () => HtmlPlay.make(File, { id: "f" })

describe("a design in the one sidebar", () => {
	it("has its pages and layers in the frame's column and none in the page, under the design's name", () =>
		onPage((page) =>
			Effect.gen(function* () {
				yield* page.expect(layersInSidebar).toExist()
				yield* page.expect(layersInPage).toBeAbsent()
				yield* page.expect(row).toExist()
				// the design's name over them, and the way to the section's list
				yield* page.expect(toList).toExist()
				yield* page.expect(name).toExist()
				// the list of designs is one press away, not shown at once
				yield* page.expect(list).toBeAbsent()
			}),
		))

	it("leads the page's header with the control that hides it, as every page does", () =>
		onPage((page) =>
			Effect.gen(function* () {
				yield* page.expect(hide).toExist()
				expect(page.root.get(hide).attrs?.["aria-expanded"]).toBe("true")
				yield* page.press("b", { code: "KeyB", meta: true })
				yield* page.expect(HtmlLocator.role("button", { name: "Show designs" })).toExist()
			}),
		))

	it("shows the list in the same column on Up, the canvas where it was, and no way back from it", () =>
		onPage((page) =>
			Effect.gen(function* () {
				yield* page.click(toList)
				yield* page.expect(list).toExist()
				yield* page.expect(layersInSidebar).toBeAbsent()
				// the open design is marked in the list; the canvas is still drawn
				yield* page.expect(openRow).toExist()
				yield* page.expect(tools).toExist()
				yield* page.expect(layersInPage).toBeAbsent()
				// the list is the top: no button in it goes up, or back to the design, so Up cannot be
				// pressed twice and the column cannot be sent round
				yield* page.expect(toList).toBeAbsent()
				yield* page.expect(Locator.attr("aria-label", "Back to Home screen")).toBeAbsent()
				yield* page.expect(HtmlLocator.role("button", { name: /^Back/ })).toBeAbsent()
			}),
		))

	it("goes into the open design again by its row in the list, and by none of the list's own controls", () =>
		onPage((page) =>
			Effect.gen(function* () {
				yield* page.click(toList)
				yield* page.expect(list).toExist()
				// a press on the open design's row goes nowhere by address, so the page is told
				yield* page.mounted(HearOpenRow, { _tag: "OpenedDesign" })
				yield* page.expect(layersInSidebar).toExist()
				yield* page.expect(list).toBeAbsent()
				yield* page.expect(toList).toExist()
			}),
		))

	it("returns from the design list and Theme to the selected row for Rename", () =>
		onPage((page) =>
			Effect.gen(function* () {
				yield* page.click(row)
				yield* page.press("2", { code: "Digit2", alt: true })
				yield* page.expect(layersInSidebar).toBeAbsent()
				yield* page.click(toList)
				yield* page.expect(list).toExist()
				yield* page.focus(HtmlLocator.role("application", { name: "Canvas" }))
				yield* page.press("r", { code: "KeyR", meta: true })
				yield* page.expect(layersInSidebar).toExist()
				const field = Locator.attr("aria-label", "Layer name").pipe(Locator.inside(sidebar))
				yield* page.expect(field).toHaveValue("Card")
				yield* page.keydown(field, "Escape")
				yield* page.expect(row).toExist()
			}),
		))

	it("goes up from a design to the list and never from the list to a design", () => {
		expect(up(INSIDE)).toEqual(LISTED)
		expect(up(LISTED)).toEqual(LISTED)
		expect(up(up(INSIDE))).toEqual(LISTED)
	})

	it("starts at its layers again for another design", async () => {
		await Effect.gen(function* () {
			const page = yield* start()
			yield* page.click(toList)
			yield* page.expect(list).toExist()
			page.root.setProps({ id: "g" })
			yield* page.expect(layersInSidebar).toExist()
			yield* page.expect(list).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(seeded().layer), Effect.runPromise)
	})
})

// SEEN in a browser: the Design | Theme selector at the kit's `sm` was 24 tall with 11px words, under
// the rows below it. It is the kit's column size, `lg`: the rows' text size and a row's height and more.
const Reference = Html.component({
	name: "Reference",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		SegmentedControl(h, {
			label: "Beside the canvas",
			value: "design",
			size: "lg",
			fullWidth: true,
			options: [
				{ value: "design", label: "Design" },
				{ value: "theme", label: "Theme" },
			],
			onChange: () => StageMessage.Noop(),
		}),
})

describe("the selector in a design's column", () => {
	it("is drawn at the kit's column size, as wide as its column", () => {
		const group = Locator.attr("aria-label", "Beside the canvas")
		return Effect.gen(function* () {
			const reference = (yield* HtmlPlay.make(Reference, {})).root.get(group).attrs?.class
			const drawn = (yield* start()).root.get(group).attrs?.class
			expect(reference).toBeTypeOf("string")
			expect(drawn).toBe(reference)
		}).pipe(Effect.scoped, Effect.provide(seeded().layer), Effect.runPromise)
	})
})
