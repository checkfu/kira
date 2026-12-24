import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { describe, expect, it } from "vitest"
import { Page } from "../src/ui/uicontext/components/AppFrame.ts"
import { AppShell, HearFrameButtons } from "../src/ui/uicontext/components/AppShell.ts"
import { iconPaths } from "../src/ui/uicontext/components/icons/paths.ts"
import { world } from "./world.ts"

// One sidebar on every page: a canvas does not take it away, the control that shows and hides it is
// in the same place on each page, and what a person chose stays as it was from one page to the next.

const Frame = Html.component({
	name: "Frame",
	model: Schema.Struct({}),
	message: Schema.Never,
	props: Schema.Struct({ page: Schema.optional(Schema.String) }),
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		AppShell(h, {
			key: "shell",
			props: { ownKeys: undefined, label: "Designs", title: "App" },
			onEmit: {},
			slots: {
				rail: h.div.children("rail"),
				sidebar: h.nav.attrs({ "aria-label": "The list" }).children("list"),
				main: h.div.children(h.props.page ?? "page"),
			},
		}),
})

// the button on the rail, and either button by its name
const onRail = Locator.attr("data-shell-region", "rail")
const showOnRail = HtmlLocator.role("button", { name: "Show designs" }).pipe(Locator.inside(onRail))
const hide = HtmlLocator.role("button", { name: "Hide designs" })

describe("a page in the frame", () => {
	it("keeps the sidebar when a canvas opens, and what a person chose from page to page", async () => {
		const { layer } = world(() => {})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Frame, { page: "list" })
			yield* page.expect(hide).toExist()
			// a canvas takes none of its width: the sidebar stays
			page.root.setProps({ page: "canvas" })
			yield* TestHost.settle
			yield* page.expect(hide).toExist()
			// put away by the person, it stays away on the next page, and comes back when asked
			yield* page.press("b", { code: "KeyB", meta: true })
			yield* page.expect(hide).toBeAbsent()
			yield* page.expect(showOnRail).toExist()
			page.root.setProps({ page: "another canvas" })
			yield* TestHost.settle
			yield* page.expect(hide).toBeAbsent()
			yield* page.press("b", { code: "KeyB", meta: true })
			yield* page.expect(hide).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN: a phone's top bar drew the wide frame's panel mark on the button that opens its menu
	it("draws the sidebar's button with the menu's three lines for a phone, from the icon set", async () => {
		const { layer } = world(() => {})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Frame, {})
			yield* page.press("b", { code: "KeyB", meta: true })
			const button = page.root.get(showOnRail)
			// both marks are drawn: the shell's width picks one, by a container query the host cannot run
			const glyphs = Locator.elements(button).flatMap((node) =>
				node.tag === "svg" ? [node.attrs?.["data-glyph"]] : [],
			)
			expect(glyphs).toEqual(["panel", "menu"])
			const lines = Locator.elements(button).find(
				(node) => node.tag === "path" && node.attrs?.["d"] === iconPaths.menu,
			)
			expect(lines).toBeDefined()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

// kira's frame: the control that shows and hides the sidebar leads the page's header, so nothing
// ever goes on top of the rail and its icons stay put from app to app. The host does no layout, so
// this pins where the button is, not pixels.

const PageFrame = Html.component({
	name: "PageFrame",
	model: Schema.Struct({}),
	message: Schema.Never,
	props: Schema.Struct({ page: Schema.optional(Schema.String) }),
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		AppShell(h, {
			key: "shell",
			props: {
				ownKeys: undefined,
				label: "Designs",
				title: "App",
				sidebarToggle: false,
				showSidebarAt: "page",
			},
			onEmit: {},
			slots: {
				rail: h.div.children(h.a.attrs({ href: "/", "aria-label": "Home" }).children("H")),
				sidebar: h.nav.attrs({ "aria-label": "The list" }).children("list"),
				main: Page(h, {
					trail: [{ label: "Designs", href: "/designs" }, { label: h.props.page ?? "A design" }],
				}),
			},
		}),
})

/** The page's header row: the one that holds the breadcrumb. */
const inHeader = Locator.make("the page's header", (root) =>
	Locator.elements(root).filter(
		(node) =>
			node.tag === "header" &&
			Locator.elements(node).some(
				(inner) => inner.tag === "nav" && inner.attrs?.["aria-label"] === "Breadcrumb",
			),
	),
)
const hideInHeader = HtmlLocator.role("button", { name: "Hide designs" }).pipe(
	Locator.inside(inHeader),
)
const showInHeader = HtmlLocator.role("button", { name: "Show designs" }).pipe(
	Locator.inside(inHeader),
)
// the sidebar's edge, drawn only while it shows
const sidebarEdge = Locator.attr("aria-label", "Resize designs").pipe(
	Locator.inside(Locator.attr("data-shell-region", "sidebar")),
)

/** The rail's first element, under the region's wrappers: its first link, or a button put on top of it. */
const firstOnRail = (rail: Locator.Node): Locator.Node | undefined => {
	const first = (rail.children ?? []).find((child) => child.tag !== undefined)
	return first === undefined || first.tag === "a" || first.tag === "button"
		? first
		: firstOnRail(first)
}

describe("the rail beside a page that draws the sidebar's button", () => {
	it("keeps Home first on the rail, and the header's button hides the sidebar and brings it back", async () => {
		const { layer } = world(() => {})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(PageFrame, {})
			// shown: the header leads with the button that hides it, and the rail starts with Home
			yield* page.expect(hideInHeader).toExist()
			yield* page.expect(sidebarEdge).toExist()
			const header = page.root.get(inHeader)
			const button = page.root.get(hideInHeader)
			expect(button.attrs?.["aria-expanded"]).toBe("true")
			expect(button.attrs?.["aria-controls"]).toBe(
				page.root.get(Locator.attr("data-shell-region", "sidebar")).attrs?.["id"],
			)
			// it leads the row, before the breadcrumb
			const order = Locator.elements(header).filter((node) => node === button || node.tag === "nav")
			expect(order[0]).toBe(button)
			expect(firstOnRail(page.root.get(onRail))?.attrs?.["aria-label"]).toBe("Home")
			// a press passes through the frame, which hears the button by its mark; the host runs no
			// listener, so the scene answers for it
			expect(button.attrs?.["data-shell-sidebar"]).toBe("")
			yield* page.mounted(HearFrameButtons, { _tag: "ClickedSidebarToggle", place: "page" })
			// hidden, without its edge: the button stays where it was and now brings it back
			yield* page.expect(sidebarEdge).toBeAbsent()
			yield* page.expect(hideInHeader).toBeAbsent()
			yield* page.expect(showInHeader).toExist()
			expect(page.root.get(showInHeader).attrs?.["aria-expanded"]).toBe("false")
			yield* page.expect(showOnRail).toBeAbsent()
			expect(firstOnRail(page.root.get(onRail))?.attrs?.["aria-label"]).toBe("Home")
			yield* page.mounted(HearFrameButtons, { _tag: "ClickedSidebarToggle", place: "page" })
			yield* page.expect(sidebarEdge).toExist()
			yield* page.expect(hideInHeader).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("does the same from ⌘B, and the choice stays on the next page", async () => {
		const { layer } = world(() => {})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(PageFrame, {})
			yield* page.expect(hideInHeader).toExist()
			yield* page.expect(showOnRail).toBeAbsent()
			yield* page.press("b", { code: "KeyB", meta: true })
			yield* page.expect(sidebarEdge).toBeAbsent()
			yield* page.expect(showInHeader).toExist()
			yield* page.expect(showOnRail).toBeAbsent()
			expect(firstOnRail(page.root.get(onRail))?.attrs?.["aria-label"]).toBe("Home")
			// another page of the same frame: still put away, with the same control
			page.root.setProps({ page: "Another design" })
			yield* TestHost.settle
			yield* page.expect(sidebarEdge).toBeAbsent()
			yield* page.expect(showInHeader).toExist()
			yield* page.press("b", { code: "KeyB", meta: true })
			yield* page.expect(hideInHeader).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
