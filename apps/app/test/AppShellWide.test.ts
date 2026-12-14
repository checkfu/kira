import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { describe, expect, it } from "vitest"
import { Page } from "../src/ui/uicontext/components/AppFrame.ts"
import { AppShell, HearFrameButtons } from "../src/ui/uicontext/components/AppShell.ts"
import { iconPaths } from "../src/ui/uicontext/components/icons/paths.ts"
import { world } from "./world.ts"

// A page that is a canvas has the width: the sidebar steps aside while it shows, comes back when
// asked, and what a person keeps for the other pages stays as it was.

const Frame = Html.component({
	name: "Frame",
	model: Schema.Struct({}),
	message: Schema.Never,
	props: Schema.Struct({ wide: Schema.optional(Schema.String) }),
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		AppShell(h, {
			key: "shell",
			props: {
				label: "Designs",
				title: "App",
				...(h.props.wide !== undefined && { wide: h.props.wide }),
			},
			onEmit: {},
			slots: {
				rail: h.div.children("rail"),
				sidebar: h.nav.attrs({ "aria-label": "The list" }).children("list"),
				main: h.div.children("page"),
			},
		}),
})

// the button on the rail, and either button by its name
const onRail = Locator.attr("data-shell-region", "rail")
const showOnRail = HtmlLocator.role("button", { name: "Show designs" }).pipe(Locator.inside(onRail))
const hide = HtmlLocator.role("button", { name: "Hide designs" })

describe("a wide page in the frame", () => {
	it("starts with the sidebar out of the way, and brings it back when asked", async () => {
		const { layer } = world(() => {})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Frame, { wide: "design-a" })
			// out of the way: nothing offers to hide it
			yield* page.expect(hide).toBeAbsent()
			yield* page.click(showOnRail)
			yield* page.expect(hide).toExist()
			// a page that is not wide, then another design: aside again there
			page.root.setProps({})
			yield* TestHost.settle
			yield* page.expect(hide).toExist()
			page.root.setProps({ wide: "design-b" })
			yield* TestHost.settle
			yield* page.expect(hide).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN: a phone's top bar drew the wide frame's panel mark on the button that opens its menu
	it("draws the sidebar's button with the menu's three lines for a phone, from the icon set", async () => {
		const { layer } = world(() => {})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Frame, { wide: "design-a" })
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

	it("leaves the sidebar where it was on a page that is not wide", async () => {
		const { layer } = world(() => {})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Frame, {})
			yield* page.expect(hide).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

// Kira's frame: the hidden sidebar's button leads the page's header, so nothing ever goes on top of
// the rail and its icons stay put from app to app. The host does no layout, so this pins where the
// button is, not pixels.

const PageFrame = Html.component({
	name: "PageFrame",
	model: Schema.Struct({}),
	message: Schema.Never,
	props: Schema.Struct({ wide: Schema.optional(Schema.String) }),
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		AppShell(h, {
			key: "shell",
			props: {
				label: "Designs",
				title: "App",
				sidebarToggle: false,
				showSidebarAt: "page",
				...(h.props.wide !== undefined && { wide: h.props.wide }),
			},
			onEmit: {},
			slots: {
				rail: h.div.children(h.a.attrs({ href: "/", "aria-label": "Home" }).children("H")),
				sidebar: h.nav.attrs({ "aria-label": "The list" }).children("list"),
				main: Page(h, { trail: [{ label: "Designs", href: "/designs" }, { label: "A design" }] }),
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
	it("keeps Home first on the rail, and the page's header brings the hidden sidebar back", async () => {
		const { layer } = world(() => {})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(PageFrame, { wide: "design-a" })
			// aside for the canvas: the rail starts with Home, the header with the button
			yield* page.expect(showOnRail).toBeAbsent()
			yield* page.expect(showInHeader).toExist()
			const header = page.root.get(inHeader)
			const button = page.root.get(showInHeader)
			expect(button.attrs?.["aria-expanded"]).toBe("false")
			expect(button.attrs?.["aria-controls"]).toBe(
				page.root.get(Locator.attr("data-shell-region", "sidebar")).attrs?.["id"],
			)
			// it leads the row, before the breadcrumb
			const order = Locator.elements(header).filter((node) => node === button || node.tag === "nav")
			expect(order[0]).toBe(button)
			expect(firstOnRail(page.root.get(onRail))?.attrs?.["aria-label"]).toBe("Home")
			yield* page.expect(sidebarEdge).toBeAbsent()
			// a press passes through the frame, which hears the button by its mark; the host runs no
			// listener, so the scene answers for it
			expect(button.attrs?.["data-shell-sidebar"]).toBe("")
			yield* page.mounted(HearFrameButtons, { _tag: "ClickedSidebarToggle", place: "page" })
			// shown, with its edge to drag: no button in the header or on the rail, and the rail still
			// starts with Home (the phone's bar keeps its own, which a wide frame does not show)
			yield* page.expect(sidebarEdge).toExist()
			yield* page.expect(showInHeader).toBeAbsent()
			yield* page.expect(showOnRail).toBeAbsent()
			expect(firstOnRail(page.root.get(onRail))?.attrs?.["aria-label"]).toBe("Home")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("draws no button in the header while the sidebar shows, and one once ⌘B hides it", async () => {
		const { layer } = world(() => {})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(PageFrame, {})
			yield* page.expect(showInHeader).toBeAbsent()
			yield* page.expect(showOnRail).toBeAbsent()
			expect(firstOnRail(page.root.get(onRail))?.attrs?.["aria-label"]).toBe("Home")
			yield* page.press("b", { code: "KeyB", meta: true })
			yield* page.expect(sidebarEdge).toBeAbsent()
			yield* page.expect(showInHeader).toExist()
			yield* page.expect(showOnRail).toBeAbsent()
			expect(firstOnRail(page.root.get(onRail))?.attrs?.["aria-label"]).toBe("Home")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
