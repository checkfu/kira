import { drawingSrc } from "@kira/board/CanvasHtml"
import { actorOf } from "@kira/board/Bots"
import { FIRST_PAGE } from "@kira/board/Designs"
import { NOT_A_COLOUR } from "@kira/board/ColourText"
import { person } from "@kira/board/Values"
import { Clock, Deferred, Effect, Layer, Schema } from "effect"
import { TestClock } from "effect/testing"
import { Html } from "effect/ui/html"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { givenUp, LeaveOnEscape, leftBy } from "../src/design/LeaveField.ts"
import { assert, describe, it, vi } from "vitest"
import { ShowPicked } from "../src/design/Folds.ts"
import { Drag as TreeDrag } from "../src/design/LayerTree.ts"
import { anchors, centredOn, DesignPage, designTrail, nudged } from "../src/design/DesignPage.ts"
import { familyOf } from "../src/design/Fonts.ts"
import { INSPECTOR_SAYS } from "../src/design/Inspector.ts"
import { colourFault, NOT_COLOUR_DRAWN } from "../src/design/InspectorColor.ts"
import type { Places } from "../src/design/ViewKept.ts"
import type { Box as StageBox } from "../src/design/StageTypes.ts"
import { boardBox, ReadPlaces, stillOnPage, withPlace } from "../src/design/ViewKept.ts"
import { SIZING_SAYS } from "../src/design/InspectorSizing.ts"
import { LINE_UP_SAYS } from "../src/design/InspectorLayout.ts"
import { ComputerFontsTold, ListComputerFonts } from "../src/kira/ComputerFonts.ts"
import { BringFonts, BroughtFont, GoogleFonts } from "../src/kira/DesignFonts.ts"
import {
	colorsIn,
	dropped,
	droppedTogether,
	grouped,
	ungrouped,
	widened,
} from "../src/design/Layers.ts"
import { linkAt, presented } from "../src/design/Present.ts"
import { computedOf } from "../src/design/Computed.ts"
import {
	earlierShown,
	framedOnView,
	onAPhone,
	openedOn,
	holderFor,
	homeFor,
	TOOL_KEYS,
	widthFitted,
	zoomPivot,
	FIT_FOOT,
	FIT_HEAD,
	frameName,
	wrapperName,
	PHONE_LOOKS,
	EMPTY_PASTE,
} from "../src/design/DesignPageRead.ts"
import { GradientBarTrack } from "../src/design/GradientBar.ts"
import { GradientPullTrack } from "../src/design/GradientHandles.ts"
import { SPACING_PULLS } from "../src/design/SpacingHandles.ts"
import { ListDrag } from "../src/design/ListDrag.ts"
import { PointTrack } from "../src/design/PathEdit.ts"
import { PenTrack } from "../src/design/Pen.ts"
import { Scrub } from "../src/design/Scrub.ts"
import { Track } from "../src/design/StageTrack.ts"
import { TypeWords } from "../src/design/TypeWords.ts"
import { FocusRow } from "../src/design/SidePanel.ts"
import { DESIGN_KEYS } from "../src/design/Keys.ts"
import { DocsSidebar } from "../src/DocsSidebar.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { ariaShortcut } from "../src/ui/uicontext/components/Menu.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { CopyLayerPng, ExportLayers } from "../src/kira/DesignExport.ts"
import type { ExportFile } from "../src/kira/DesignExport.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A design file's page and its sidebar on a real board: the canvas is the board's layers drawn
// as elements, and a frame added on the page is in the board after.

/** What a header's trail reads, crumb by crumb. */
const labels = (trail: ReturnType<typeof designTrail>) => trail.map((each) => each.label)

/** The page as the shell draws it: inside the words, the clock and the toasts. */
const File = Html.component({
	name: "File",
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
						// the app's toaster, so a toast's words are on the page
						Toaster(h, {
							children: [
								h.div.children(
									DocsSidebar(h, { key: "designs", props: { kind: "design", current: "f" } }),
									DocsSidebar(h, { key: "docs", props: { kind: "doc", current: null } }),
									DesignPage(h, { key: "page", props: { id: "f" } }),
								),
							],
						}),
				}),
		}),
})

/** What is in the page header's trail, where the design's name stands. */
const inTrail = (locator: Locator.Locator) =>
	Locator.inside(HtmlLocator.role("navigation", { name: "Breadcrumb" }), locator)

/** A key pressed in a field, as leftBy reads one: taken when the field's own handler took it. */
const press = (key: string, taken = false) => ({ key, taken })

/** An element under a click, as linkAt reads one: its link, or none. */
const linking = (link: string | null) => ({ getAttribute: () => link })

const seeded = (designEdits: Effect.Effect<void> | null = null) =>
	world(
		(board) => {
			board.docs.create({ id: "f", kind: "design", title: "Home screen" }, person(BEA, 2), "k1")
			board.docs.create({ id: "d", title: "Launch plan" }, person(BEA, 3), "k2")
			board.designs.edit(
				"f",
				0,
				[
					{
						id: "o1",
						_tag: "AddLayer",
						layer: "card",
						kind: "frame",
						home: { page: FIRST_PAGE },
						place: "i",
						name: "Card",
						styles: { display: "flex", "background-color": "#ffffff" },
					},
					{
						id: "o2",
						_tag: "AddLayer",
						layer: "title",
						kind: "text",
						home: { parent: "card" },
						place: "i",
						content: "Hello there",
						styles: { color: "red", "font-size": "20px" },
					},
				],
				person(BEA, 4),
			)
		},
		[],
		{ environments: [], vaults: [] },
		null,
		[],
		null,
		designEdits,
	)

const read = (board: ReturnType<typeof world>["board"]) =>
	board.designs.edit("f", 0, [], person(BEA, 9)).layers

/** A new design with nothing on it, its edits waiting for `designEdits`. */
const emptyDesign = (designEdits: Effect.Effect<void>) =>
	world(
		(board) => {
			board.docs.create({ id: "f", kind: "design", title: "Home screen" }, person(BEA, 2), "k1")
		},
		[],
		{ environments: [], vaults: [] },
		null,
		[],
		null,
		designEdits,
	)

/** The frames straight on the page, by name, each with the kinds of what it holds. */
const framesHolding = (board: ReturnType<typeof world>["board"]) => {
	const layers = read(board).filter((each) => !each.deleted)
	return layers
		.filter((each) => each.parent === null)
		.map((frame) => [
			frame.name,
			layers.filter((each) => each.parent === frame.id).map((each) => each.kind),
		])
}

/** A design's edits held back until `letGo`, once `state.on` is set. */
const holding = () => {
	const state = { on: false, release: Deferred.makeUnsafe<void>() }
	const wait = Effect.suspend(() => (state.on ? Deferred.await(state.release) : Effect.void))
	const letGo = Effect.suspend(() => {
		state.on = false
		return Deferred.succeed(state.release, undefined)
	})
	return { state, wait, letGo }
}

/** The layers made beyond the seeded frame and its text. */
const others = (board: ReturnType<typeof world>["board"]) =>
	read(board).filter((each) => !each.deleted && !["card", "title"].includes(each.id))

const topFrames = (board: ReturnType<typeof world>["board"]) =>
	board.designs
		.edit("f", 0, [], person(BEA, 9))
		.layers.filter((layer) => layer.parent === null)
		.map((layer) => layer.name)

const frameNamed = (board: ReturnType<typeof world>["board"], name: string) =>
	read(board).find((each) => each.name === name)?.id ?? ""

/** How many changes the board has written to the design's canvas: each is a step for ⌘Z. */
const canvasLines = (board: ReturnType<typeof world>["board"]) =>
	board.history("doc", "f").filter((each) => each.field === "canvas").length

/** Words drawn on the canvas. */
const canvasText = (words: string) =>
	Locator.inside(HtmlLocator.role("application", { name: "Canvas" }), Locator.text(words))

/** A layer with nothing but where it is. */
const plain = (id: string, kind: "frame" | "text", parent: string | null, place: string) => ({
	id,
	kind,
	page: parent === null ? "p" : null,
	parent,
	place,
	name: id,
	content: "",
	deleted: false,
	hidden: false,
	locked: false,
	component: false,
	master: null,
	textStyle: null,
	link: null,
	styles: {},
})

/** A frame with these styles, for reading a design's colors. */
const styled = (id: string, styles: Record<string, string>, deleted = false) => ({
	...plain(id, "frame", null, "i"),
	styles,
	deleted,
})

/** As much of a layer as says whether it holds others. */
const held = (
	id: string,
	kind: "frame" | "text",
	parent: string | null,
	styles: Readonly<Record<string, string>> = {},
) => ({ id, kind, parent, styles, deleted: false, master: null })

/** Each side of a box's property, with one value. */
const four = (prefix: string, suffix: string, value: string) =>
	Object.fromEntries(
		["top", "right", "bottom", "left"].map((side) => [`${prefix}${side}${suffix}`, value]),
	)
/** Each corner's radius, with one value. */
const corners = (value: string) =>
	Object.fromEntries(
		["top-left", "top-right", "bottom-right", "bottom-left"].map((corner) => [
			`border-${corner}-radius`,
			value,
		]),
	)

/** A layer's row in the layers list, by the start of its name. */
/** The codes of the keys a binding names that are not a letter or a digit. */
const KEY_CODES = new Map([
	["[", "BracketLeft"],
	["]", "BracketRight"],
	["=", "Equal"],
	["-", "Minus"],
	[".", "Period"],
	[",", "Comma"],
	["backspace", "Backspace"],
	["escape", "Escape"],
	["enter", "Enter"],
	["left", "ArrowLeft"],
	["right", "ArrowRight"],
	["up", "ArrowUp"],
	["down", "ArrowDown"],
	["f2", "F2"],
	["\\", "Backslash"],
	["tab", "Tab"],
	["pageup", "PageUp"],
	["pagedown", "PageDown"],
])

/** Enter on the canvas, as the stage tells of it: its own, not a button's over it. */
const ENTER = { key: "Enter", code: "Enter", mod: false, shift: false, alt: false }

/** A tool's button in the strip of tools, by its name. */
const toolInBar = (name: string) =>
	Locator.inside(
		HtmlLocator.role("toolbar", { name: "Tools" }),
		HtmlLocator.role("button", { name }),
	)

const zoomLevel = (label: string) =>
	Locator.inside(
		HtmlLocator.role("group", { name: "Zoom" }),
		HtmlLocator.role("button", { name: label }),
	)

const boxAt = (x: number, y: number) => ({ x, y, width: 100, height: 40 })

const drawnAs = (id: string) =>
	Locator.inside(
		HtmlLocator.role("application", { name: "Canvas" }),
		Locator.attr("data-layer", id),
	)

const layerRow = (name: string) =>
	HtmlLocator.role("button", { name: new RegExp(`^${name}`) }).pipe(
		Locator.inside(HtmlLocator.role("region", { name: "Layers" })),
	)

/** Where the canvas looks, read back from how its plane is drawn; it fails when it is not drawn so. */
const cameraOf = (style: string) => {
	const drawn = /translate\((-?[\d.e-]+)px, (-?[\d.e-]+)px\) scale\(([\d.e-]+)\)/u.exec(style)
	if (drawn === null) {
		throw new Error(`the plane is not drawn by a camera: ${style}`)
	}
	const [x = 0, y = 0, zoom = 1] = drawn.slice(1).map(Number)
	return { x: -x / zoom, y: -y / zoom, zoom }
}

/** A length in pixels, as a number: "80px" is 80. */
const px = (value: string | undefined) => Number((value ?? "").replace("px", ""))

/** A section of the inspector, and the fields it shows. */
const region = (name: string) => HtmlLocator.role("region", { name })
const fieldsIn = (name: string) => Locator.tag("input").pipe(Locator.inside(region(name)))

const item = (name: RegExp) => HtmlLocator.role("menuitem", { name })

const row = (name: string) =>
	Locator.inside(
		HtmlLocator.role("region", { name: "Pages" }),
		HtmlLocator.role("button", { name }),
	)

const carried = (phase: "start" | "move" | "end", copy: boolean) => ({
	_tag: "MovedLayer" as const,
	layer: "card",
	phase,
	dx: 80,
	dy: 60,
	from: { x: 0, y: 0 },
	copy,
})

const pageItem = (name: string) =>
	HtmlLocator.role("menuitem", { name: new RegExp(`^${name}`, "u") })

/** One kind of token in the Theme tab. */
const tokensOfKind = (name: string) => HtmlLocator.role("region", { name: `${name} tokens` })

/** A field of one kind of token, by its label. */
const tokenField = (name: string, label: string) =>
	Locator.inside(tokensOfKind(name), HtmlLocator.label(label, { exact: true }))

describe("a design file's page", () => {
	// a phone has no tools for a design: with something on the page it said nothing about that,
	// and a press on a layer did nothing. The words are in the page for a narrow screen to show
	it("says, for a phone, that a design with something on it is for looking at there", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(HtmlLocator.role("button", { name: "Page 1" })).toExist()
			yield* page.expect(Locator.text(PHONE_LOOKS)).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("lists design files apart from docs, and draws the file's layers", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			// each sidebar lists its own kind
			yield* page
				.expect(
					Locator.inside(
						HtmlLocator.role("navigation", { name: "Designs" }),
						Locator.text("Home screen"),
					),
				)
				.toExist()
			yield* page
				.expect(
					Locator.inside(
						HtmlLocator.role("navigation", { name: "Docs" }),
						Locator.text("Launch plan"),
					),
				)
				.toExist()
			yield* page
				.expect(
					Locator.inside(
						HtmlLocator.role("navigation", { name: "Docs" }),
						Locator.text("Home screen"),
					),
				)
				.toBeAbsent()
			// the canvas: the page, the frame by its name, and the words in it
			yield* page.expect(HtmlLocator.role("button", { name: "Page 1" })).toExist()
			yield* page.expect(Locator.text("Hello there")).toExist()
			yield* page.expect(Locator.text("Card")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// the tools stand in a strip beside the canvas, in the order people know: the pointer or the tool
	// in hand, and each named alone, its letters given as its keys
	it("keeps its tools in one strip beside the canvas, the pointer or the pen in hand", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			const tools = HtmlLocator.role("toolbar", { name: "Tools" })
			const tool = (name: string) => Locator.inside(tools, HtmlLocator.role("button", { name }))
			for (const [name, keys, shown] of [
				["Move", "V", "V"],
				["Pan", "H", "H"],
				["Comment", "C", "C"],
				["Add frame", "F A", "F or A"],
				["Add rectangle", "R", "R"],
				["Add ellipse", "O", "O"],
				["Add shader", "S", "S"],
				["Pen", "P", "P"],
				["Add text", "T", "T"],
			] as const) {
				yield* page.expect(tool(name)).toHaveAttribute("aria-keyshortcuts", keys)
				// its name no longer says it: the tooltip shows the key to a sighted person
				yield* page.expect(tool(name)).toHaveAttribute("title", `${name} — ${shown}`)
			}
			yield* page.expect(tool("Move")).toHaveAttribute("aria-pressed", "true")
			yield* page.expect(tool("Pen")).toHaveAttribute("aria-pressed", "false")
			yield* page.click(tool("Pen"))
			yield* page.expect(tool("Pen")).toHaveAttribute("aria-pressed", "true")
			yield* page.expect(tool("Move")).toHaveAttribute("aria-pressed", "false")
			// the pointer back puts the pen away
			yield* page.click(tool("Move"))
			yield* page.expect(tool("Move")).toHaveAttribute("aria-pressed", "true")
			yield* page.expect(tool("Pen")).toHaveAttribute("aria-pressed", "false")
			// one bar of tools on the page: none left in the header
			yield* page.expect(HtmlLocator.role("toolbar", { name: "Tools" })).toHaveCount(1)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("puts any tool away at Escape with the focus on its button", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			for (const name of ["Add rectangle", "Pan", "Comment", "Pen"]) {
				yield* page.click(toolInBar(name))
				yield* page.expect(toolInBar(name)).toHaveAttribute("aria-pressed", "true")
				yield* page.press("Escape")
				yield* page.expect(toolInBar("Move")).toHaveAttribute("aria-pressed", "true")
			}
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// Select's tooltip says V: the key does what the button does
	it("puts the pen away with V, as Select does", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.press("p")
			yield* page.expect(Locator.text("Click to start a path", { exact: false })).toExist()
			yield* page.press("v")
			yield* page.expect(Locator.text("Click to start a path", { exact: false })).toBeAbsent()
			yield* page.expect(toolInBar("Move")).toHaveAttribute("aria-pressed", "true")
			yield* page.expect(toolInBar("Pen")).toHaveAttribute("aria-pressed", "false")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("adds a frame to the page, and the board holds it", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(Locator.text("Hello there")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Add frame" }))
			yield* page.click(HtmlLocator.role("button", { name: "Add frame" }))
			yield* page.expect(HtmlLocator.role("button", { name: "Frame 2" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(topFrames(board), ["Card", "Frame 2"])
	})

	it("changes the selected layer from the inspector, and says so when the board refuses a value", async () => {
		const { board, layer } = seeded()
		const title = () => read(board).find((each) => each.id === "title")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			// nothing is selected: the inspector says so
			yield* page.expect(Locator.text("Select a layer to see and change its styles.")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
			// a selected layer can be copied as the HTML it is
			yield* page.expect(HtmlLocator.role("button", { name: "Copy HTML" })).toExist()
			// the file's tokens are in reach while a layer is selected: made here, then picked for it
			yield* page.click(HtmlLocator.role("radio", { name: "Theme" }))
			yield* page.click(HtmlLocator.role("button", { name: "New color token" }))
			yield* page.expect(HtmlLocator.label("Token color-1")).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Copy HTML" })).toExist()
			yield* page.change(HtmlLocator.label("Font size"), "32px")
			yield* page.expect(HtmlLocator.label("Font size")).toHaveValue("32")
			yield* page.change(HtmlLocator.label("Words"), "Goodbye")
			yield* page.click(HtmlLocator.role("radio", { name: "Design" }))
			yield* page.expect(HtmlLocator.role("button", { name: "Goodbye" })).toExist()
			// a value the board will not keep, on a property that is no color's
			yield* page.change(HtmlLocator.label("Font size"), "url(javascript:alert(1))")
			yield* page.expect(Locator.text("That value can't be used there.")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(title()?.styles, { color: "red", "font-size": "32px" })
		assert.strictEqual(title()?.content, "Goodbye")
	})

	it("shows, greyed, what a layer is drawn with where nothing is stored", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
			// the stage says what the browser draws the text with
			yield* page.mounted(Track, {
				_tag: "Computed",
				values: { "line-height": "30px", "font-size": "20px", "font-family": "Inter, sans-serif" },
			})
			// a field nothing stores shows it as its placeholder; a stored one keeps its value
			yield* page.expect(HtmlLocator.label("Line height")).toHaveValue("")
			yield* page.expect(HtmlLocator.label("Line height")).toHaveAttribute("placeholder", "30")
			yield* page.expect(HtmlLocator.label("Font size")).toHaveValue("20")
			// a choice left empty names it in place of a dash
			yield* page.expect(HtmlLocator.role("button", { name: "Font: Inter" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("reads only the inspector's properties as drawn, leaving out those that say nothing", () => {
		const drawn = new Map([
			["width", "123.4567px"],
			["line-height", "normal"],
			["opacity", "1"],
			["position", "static"],
			["font-weight", "400"],
			["background-color", "rgba(0, 0, 0, 0)"],
			["color", "rgb(255, 0, 0)"],
			["padding-top", "0px"],
			["cursor", "pointer"],
		])
		assert.deepStrictEqual(computedOf({ getPropertyValue: (prop) => drawn.get(prop) ?? "" }), {
			width: "123.46px",
			"font-weight": "400",
			color: "rgb(255, 0, 0)",
		})
	})

	it("offers the selected layer as a page of HTML beside its pictures, and no SVG of a text", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
			const format = HtmlLocator.role("combobox", { name: "Format" })
			const offered = (name: string) => Locator.inside(format, HtmlLocator.role("option", { name }))
			for (const name of ["PNG", "JPG", "PDF", "HTML"]) {
				yield* page.expect(offered(name)).toExist()
			}
			// a text in an SVG would show in a browser and nowhere else
			yield* page.expect(offered("SVG")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("saves the layer picked from the File menu too, and says to pick one when none is", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			const file = HtmlLocator.role("button", { name: "File" })
			yield* page.click(file)
			// the rows are there whatever is picked, off with nothing picked, saying why
			for (const name of ["Save as PNG 1x", "Save as PNG 2x", "Save as HTML"]) {
				yield* page
					.expect(HtmlLocator.role("menuitem", { name: `${name} · pick a frame first` }))
					.toHaveAttribute("aria-disabled", "true")
			}
			yield* page.click(file)
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.mounted(Track, {
				_tag: "Measured",
				box: { x: 0, y: 0, width: 320, height: 200 },
				lie: { width: 320, height: 200, turn: 0 },
			})
			yield* page.click(file)
			for (const name of ["Save as PNG 1x", "Save as PNG 2x", "Save as HTML"]) {
				yield* page.expect(HtmlLocator.role("menuitem", { name })).toExist()
			}
			yield* page.expect(HtmlLocator.role("menuitem", { name: /pick a frame first/u })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("saves a PNG at the layer's drawn size or at twice it, as picked", async () => {
		const { layer } = seeded()
		const asked: Array<{ as: string; scale: number | undefined }> = []
		const saving = ExportLayers.toLayer(
			Effect.succeed(({ files }) =>
				Effect.sync(() => {
					asked.push(...files.map(({ as, scale }) => ({ as, scale })))
					return true
				}),
			),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.mounted(Track, {
				_tag: "Measured",
				box: { x: 0, y: 0, width: 320, height: 200 },
				lie: { width: 320, height: 200, turn: 0 },
			})
			const file = HtmlLocator.role("button", { name: "File" })
			yield* page.click(file)
			yield* page.click(HtmlLocator.role("menuitem", { name: "Save as PNG 1x" }))
			yield* page.click(file)
			yield* page.click(HtmlLocator.role("menuitem", { name: "Save as PNG 2x" }))
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, saving)), Effect.runPromise)
		assert.deepStrictEqual(asked, [
			{ as: "png", scale: 1 },
			{ as: "png", scale: 2 },
		])
	})

	// KIR-252: on a page of one frame, saving needs no pick: the page's frame is what is saved, at
	// the size the stage read it drawn
	it("saves the page's only frame as a picture with nothing picked", async () => {
		const { layer } = seeded()
		const asked: Array<{ name: string; width: number; height: number }> = []
		const saving = ExportLayers.toLayer(
			Effect.succeed(({ name, files }) =>
				Effect.sync(() => {
					for (const { width, height } of files.flatMap((file) => file.pages)) {
						asked.push({ name, width, height })
					}
					return true
				}),
			),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			const file = HtmlLocator.role("button", { name: "File" })
			// before the stage has read the frame the saves are off, saying why
			yield* page.click(file)
			yield* page
				.expect(HtmlLocator.role("menuitem", { name: "Save as PNG 1x · pick a frame first" }))
				.toHaveAttribute("aria-disabled", "true")
			yield* page.click(file)
			yield* page.mounted(Track, {
				_tag: "MeasuredLone",
				box: { x: 100, y: 100, width: 320, height: 200 },
			})
			yield* page.click(file)
			yield* page.click(HtmlLocator.role("menuitem", { name: "Save as PNG 1x" }))
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, saving)), Effect.runPromise)
		assert.deepStrictEqual(asked, [{ name: "Card", width: 320, height: 200 }])
	})

	it("saves the layer picked each way its Export section lists, and its settings are its own", async () => {
		const { layer } = seeded()
		const asked: Array<ExportFile> = []
		const saving = ExportLayers.toLayer(
			Effect.succeed(({ files }) =>
				Effect.sync(() => {
					asked.push(...files)
					return true
				}),
			),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			const save = HtmlLocator.role("button", { name: "Export" })
			// what is said of a copy rises above the section: SEEN: "Copied as React" lay over Copy as
			// Tailwind, and stayed for as long as the pointer was there to press it
			const section = HtmlLocator.role("region", { name: "Export" })
			yield* page.expect(section).toHaveAttribute("data-toast-avoid", "")
			yield* page.expect(section).toHaveAttribute("aria-label", "Export")
			// not drawn yet: there is no size to save it at
			yield* page.expect(save).toHaveAttribute("disabled", "")
			yield* page.mounted(Track, {
				_tag: "Measured",
				box: { x: 0, y: 0, width: 320, height: 200 },
				lie: { width: 320, height: 200, turn: 0 },
			})
			yield* page.click(save)
			yield* page.click(HtmlLocator.role("button", { name: "Add an export setting" }))
			yield* page.change(HtmlLocator.role("combobox", { name: "Format 2" }), "jpg")
			yield* page.change(HtmlLocator.role("combobox", { name: "Size 2" }), "width")
			yield* page.change(HtmlLocator.role("textbox", { name: "Width in pixels 2" }), "160")
			yield* page.change(
				HtmlLocator.role("textbox", { name: "Ending of the file's name 2" }),
				"-small",
			)
			yield* page.click(HtmlLocator.role("button", { name: "Export 2 files" }))
			// another layer is saved as the first way until it is changed, and this one keeps its own
			yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
			yield* page.expect(HtmlLocator.role("combobox", { name: "Format 2" })).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.expect(HtmlLocator.role("combobox", { name: "Format 2" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, saving)), Effect.runPromise)
		assert.deepStrictEqual(
			asked.map(({ name, as, scale }) => ({ name, as, scale })),
			[
				{ name: "Card.png", as: "png", scale: 2 },
				{ name: "Card.png", as: "png", scale: 2 },
				{ name: "Card-small.jpg", as: "jpg", scale: 0.5 },
			],
		)
	})

	it("copies the selected layer's picture as a PNG, and says so, or why the browser would not", async () => {
		const { layer } = seeded()
		const answers = ["copied", "refused"] as const
		const asked: Array<{ html: string; width: number }> = []
		const copying = CopyLayerPng.toLayer(
			Effect.succeed(({ html, width }) =>
				Effect.sync(() => {
					asked.push({ html, width })
					return answers[asked.length - 1] ?? "undrawn"
				}),
			),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			const copy = HtmlLocator.role("button", { name: "Copy as PNG" })
			// not drawn yet: there is no size to draw it at
			yield* page.expect(copy).toBeDisabled()
			yield* page.mounted(Track, {
				_tag: "Measured",
				box: { x: 0, y: 0, width: 320, height: 200 },
				lie: { width: 320, height: 200, turn: 0 },
			})
			yield* page.click(copy)
			yield* page.expect(Locator.text("Copied as PNG")).toExist()
			yield* page.click(copy)
			yield* page
				.expect(Locator.text("Couldn't copy: the browser didn't allow the clipboard"))
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, copying)), Effect.runPromise)
		assert.strictEqual(asked.length, 2)
		assert.match(asked[0]?.html ?? "", /Hello there/u)
	})

	// SEEN: a layer placed by its left and top was saved as an empty picture, and words that take
	// their color and font from the frame they are in were saved in black Inter
	it("draws a layer's picture from the whole frame it is in, which gives it its place and type", async () => {
		const { layer } = seeded()
		const saved: Array<ExportFile["pages"][number]> = []
		const asked: Array<{ html: string; layer: string }> = []
		const ways = Layer.merge(
			CopyLayerPng.toLayer(
				Effect.succeed(({ html, layer: id }) =>
					Effect.sync(() => {
						asked.push({ html, layer: id })
						return "copied" as const
					}),
				),
			),
			ExportLayers.toLayer(
				Effect.succeed(({ files }) =>
					Effect.sync(() => {
						saved.push(...files.flatMap((file) => file.pages))
						return true
					}),
				),
			),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
			yield* page.mounted(Track, {
				_tag: "Measured",
				box: { x: 20, y: 20, width: 90, height: 21 },
				lie: { width: 90, height: 21, turn: 0 },
			})
			yield* page.click(HtmlLocator.role("button", { name: "Copy as PNG" }))
			yield* page.click(HtmlLocator.role("button", { name: "Export" }))
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, ways)), Effect.runPromise)
		for (const each of [...asked, ...saved]) {
			assert.match(each.html, /^<div [^>]*data-name="Card"/u)
			assert.include(each.html, `data-layer="${each.layer}" data-kind="text"`)
		}
		assert.strictEqual(asked.length + saved.length, 2)
	})

	it("saves a layer as a page at the size it was laid out, with the type its words are drawn in", async () => {
		const { layer } = seeded()
		const saved: Array<string> = []
		const saving = ExportLayers.toLayer(
			Effect.succeed(({ files }) =>
				Effect.sync(() => {
					saved.push(...files.flatMap((file) => file.pages.map((page) => page.html)))
					return true
				}),
			),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
			yield* page.mounted(Track, {
				_tag: "Measured",
				box: { x: 20, y: 20, width: 90, height: 21 },
				lie: { width: 90, height: 21, turn: 0 },
			})
			yield* page.mounted(Track, {
				_tag: "Computed",
				values: { width: "90.27px", height: "21px" },
			})
			yield* page.change(HtmlLocator.role("combobox", { name: "Format" }), "html")
			yield* page.click(HtmlLocator.role("button", { name: "Export" }))
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, saving)), Effect.runPromise)
		assert.match(saved[0] ?? "", /width: 90\.27px; min-height: 21px/u)
		assert.match(saved[0] ?? "", /font-family: Inter, system-ui, sans-serif/u)
	})

	it("offers the selected layer as code, and as an SVG only when it is a drawing", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			// what each copies is the board's layerReact and layerTailwind, tested there
			yield* page.expect(HtmlLocator.role("button", { name: "Copy as React" })).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Copy as Tailwind" })).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Copy as SVG" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("picks a text's font from stacks every browser draws, and keeps one written otherwise", async () => {
		const { board, layer } = seeded()
		const title = () => read(board).find((each) => each.id === "title")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
			yield* page.click(HtmlLocator.role("button", { name: /^Font: / }))
			yield* page.click(HtmlLocator.role("menuitem", { name: /^System serif/ }))
			yield* page.expect(HtmlLocator.role("button", { name: "Font: System serif" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(title()?.styles["font-family"], "ui-serif, Georgia, serif")
		// a font written another way, by an agent or a paste, is still offered as it is
		board.designs.edit(
			"f",
			0,
			[{ id: "o9", _tag: "SetStyle", layer: "title", prop: "font-family", value: "Lobster" }],
			person(BEA, 10),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
			yield* page.click(HtmlLocator.role("button", { name: "Font: Lobster" }))
			yield* page.expect(HtmlLocator.role("menuitem", { name: /^Lobster.*Now/ })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// a dense panel: each caption short and inside its field, each field still named in full aloud
	it("keeps the inspector's fields dense, each named in full, its limits folded until wanted", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			const size = HtmlLocator.role("region", { name: "Layout" })
			// W and H inside their fields; the number alone in each, the unit after it
			for (const [caption, name] of [
				["W", "Width"],
				["H", "Height"],
			] as const) {
				yield* page.expect(Locator.inside(size, Locator.text(caption, { exact: true }))).toExist()
				const field = Locator.inside(size, HtmlLocator.label(name, { exact: true }))
				yield* page.expect(field).toExist()
			}
			// a width typed alone is in pixels: its number shown, the unit after it
			yield* page.expect(Locator.inside(size, Locator.text("px", { exact: true }))).toBeAbsent()
			yield* page.change(Locator.inside(size, HtmlLocator.label("Width", { exact: true })), "240")
			yield* page
				.expect(Locator.inside(size, HtmlLocator.label("Width", { exact: true })))
				.toHaveValue("240")
			yield* page.expect(Locator.inside(size, Locator.text("px", { exact: true }))).toExist()
			// each axis's sizing is one row, its letter before it, and still named in full
			for (const name of ["Width sizing", "Height sizing"]) {
				yield* page.expect(Locator.inside(size, HtmlLocator.role("combobox", { name }))).toExist()
			}
			yield* page
				.expect(Locator.inside(size, Locator.text("Width sizing", { exact: true })))
				.toBeAbsent()
			// pointed at, a row says what each way to size it means along its axis
			for (const said of [
				"Fixed keeps the width set. Fit is as wide as what is in it. Fill is as wide as its frame lets it be. Relative is a share of its frame's width.",
				"Fixed keeps the height set. Fit is as tall as what is in it. Fill is as tall as its frame lets it be. Relative is a share of its frame's height.",
			]) {
				yield* page.expect(Locator.inside(size, Locator.attr("title", said))).toExist()
			}
			// a choice has its caption inside its frame too, and is named by it
			const layout = HtmlLocator.role("region", { name: "Layout" })
			for (const name of ["Align in its frame"]) {
				yield* page.expect(HtmlLocator.role("combobox", { name })).toExist()
			}
			yield* page
				.expect(Locator.inside(layout, Locator.text("Align in its frame", { exact: true })))
				.toExist()
			// every field is reached by its whole name, whatever its caption says
			for (const name of ["Width", "Height", "Rotation", "Grow", "Opacity"]) {
				yield* page.expect(HtmlLocator.label(name, { exact: true })).toExist()
			}
			// the limits take no room until asked for, then stay open
			yield* page.expect(HtmlLocator.label("Min width")).toBeAbsent()
			yield* page
				.expect(HtmlLocator.role("button", { name: "Min and max sizes" }))
				.toHaveAttribute("aria-expanded", "false")
			yield* page.click(HtmlLocator.role("button", { name: "Min and max sizes" }))
			for (const name of ["Min width", "Min height", "Max width", "Max height"]) {
				yield* page.expect(HtmlLocator.label(name, { exact: true })).toExist()
			}
			// one set shows them all, without asking, on the next look
			yield* page.change(HtmlLocator.label("Min height"), "64")
			yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.expect(HtmlLocator.label("Min height")).toHaveValue("64")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says what the inspector's design words mean when they are pointed at", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			// the words on the controls stay; pointed at, each says plainly what it does
			const width = HtmlLocator.role("combobox", { name: "Width sizing" })
			for (const [name, says] of [
				["Fit", SIZING_SAYS.fit],
				["Fill", SIZING_SAYS.fill],
			] as const) {
				yield* page
					.expect(Locator.inside(width, HtmlLocator.role("option", { name })))
					.toHaveAttribute("title", says)
			}
			for (const says of [
				INSPECTOR_SAYS.grow,
				LINE_UP_SAYS,
				INSPECTOR_SAYS.clip,
				INSPECTOR_SAYS.gap,
				INSPECTOR_SAYS.padding,
				INSPECTOR_SAYS.linkTo,
			]) {
				yield* page.expect(Locator.attr("title", says)).toHaveCount(1)
			}
			yield* page
				.expect(HtmlLocator.role("button", { name: "Make component" }))
				.toHaveAttribute("title", INSPECTOR_SAYS.makeComponent)
			// the limits say theirs once they are opened
			yield* page.click(HtmlLocator.role("button", { name: "Min and max sizes" }))
			yield* page.expect(Locator.attr("title", INSPECTOR_SAYS.maxWidth)).toHaveCount(1)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("turns a frame, bounds its size, and blurs what is behind it", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.change(HtmlLocator.label("Rotation"), "12deg")
			yield* page.click(HtmlLocator.role("button", { name: "Min and max sizes" }))
			yield* page.change(HtmlLocator.label("Min width"), "120px")
			yield* page.change(HtmlLocator.label("Max height"), "400px")
			yield* page.click(HtmlLocator.role("button", { name: "Add filter" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Backdrop blur" }))
			yield* page.change(HtmlLocator.label("Backdrop 1 amount"), "8")
			yield* page.expect(HtmlLocator.label("Rotation")).toHaveValue("12deg")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const card = read(board).find((each) => each.id === "card")?.styles ?? {}
		assert.deepInclude(card, {
			rotate: "12deg",
			"min-width": "120px",
			"max-height": "400px",
			"backdrop-filter": "blur(8px)",
		})
	})

	it("lays a frame out as a grid of so many columns, and spans a layer in it", async () => {
		const { board, layer } = seeded()
		const styles = (id: string) => read(board).find((each) => each.id === id)?.styles ?? {}
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.expect(HtmlLocator.label("Columns")).toHaveCount(0)
			yield* page.click(HtmlLocator.role("radio", { name: "Grid" }))
			// a count is that many equal columns, shown back as the count
			yield* page.change(HtmlLocator.label("Columns"), "3")
			yield* page.expect(HtmlLocator.label("Columns")).toHaveValue("3")
			// other tracks are CSS as typed
			yield* page.change(HtmlLocator.label("Rows"), "auto 1fr")
			yield* page.change(HtmlLocator.label("Flow"), "row dense")
			yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
			yield* page.change(HtmlLocator.label("Column span"), "span 2")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepInclude(styles("card"), {
			display: "grid",
			"grid-template-columns": "repeat(3, minmax(0, 1fr))",
			"grid-template-rows": "auto 1fr",
			"grid-auto-flow": "row dense",
		})
		assert.strictEqual(styles("title")["grid-column-end"], "span 2")
	})

	it("places a layer by offsets in its frame, which becomes their origin", async () => {
		const { board, layer } = seeded()
		const styles = (id: string) => read(board).find((each) => each.id === id)?.styles ?? {}
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
			// in the flow, it has no offsets to set
			yield* page.expect(HtmlLocator.label("X")).toHaveCount(0)
			yield* page.click(HtmlLocator.role("switch", { name: "Absolute position" }))
			yield* page.change(HtmlLocator.label("X"), "24px")
			yield* page.change(HtmlLocator.label("Y"), "40px")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepInclude(styles("title"), { position: "absolute", left: "24px", top: "40px" })
		assert.strictEqual(styles("card").position, "relative")
	})

	it("nudges what is placed by offsets, a pixel or ten, and leaves the rest", () => {
		const layers = [
			{
				id: "a",
				locked: false,
				parent: null,
				styles: { position: "absolute", left: "10px", top: "4px" },
			},
			{ id: "b", locked: false, parent: null, styles: {} },
			{
				id: "c",
				locked: true,
				parent: null,
				styles: { position: "absolute", left: "0px", top: "0px" },
			},
			{ id: "d", locked: false, parent: null, styles: { position: "absolute", left: "50%" } },
		]
		assert.deepStrictEqual(nudged(layers, { x: -10, y: 0 }), [
			{ _tag: "SetStyle", layer: "a", prop: "left", value: "0px" },
			{ _tag: "SetStyle", layer: "d", prop: "left", value: "calc(50% - 10px)" },
		])
		assert.deepStrictEqual(nudged(layers, { x: 0, y: 1 }), [
			{ _tag: "SetStyle", layer: "a", prop: "top", value: "5px" },
		])
	})

	it("moves the selected placed layer with the arrows", async () => {
		const { board, layer } = seeded()
		board.designs.edit(
			"f",
			0,
			[
				{ id: "n1", _tag: "SetStyle", layer: "title", prop: "position", value: "absolute" },
				{ id: "n2", _tag: "SetStyle", layer: "title", prop: "left", value: "20px" },
				{ id: "n3", _tag: "SetStyle", layer: "title", prop: "top", value: "20px" },
			],
			person(BEA, 30),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(layerRow("Hello there"))
			const canvas = HtmlLocator.role("application", { name: "Canvas" })
			yield* page.keydown(canvas, "ArrowRight", { code: "ArrowRight" })
			yield* page.keydown(canvas, "ArrowDown", { code: "ArrowDown", shift: true })
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepInclude(read(board).find((each) => each.id === "title")?.styles ?? {}, {
			left: "21px",
			top: "28px",
		})
	})

	it("makes a frame the origin of offsets only when it is not one already", () => {
		const layers = [
			{ id: "a", parent: null, styles: {} },
			{ id: "b", parent: "a", styles: {} },
			{ id: "c", parent: "a", styles: {} },
			{ id: "d", parent: null, styles: { position: "sticky" } },
			{ id: "e", parent: "d", styles: {} },
		]
		assert.deepStrictEqual(anchors(layers, ["b", "c", "e"]), [
			{ _tag: "SetStyle", layer: "a", prop: "position", value: "relative" },
		])
	})

	it("keeps the words being typed in the inspector while the page draws again", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
			yield* page.type(HtmlLocator.label("Words"), "Goodb")
			// the page draws again while the words are half typed: they stay
			yield* page.click(HtmlLocator.role("button", { name: "Zoom in" }))
			yield* page.expect(HtmlLocator.label("Words")).toHaveValue("Goodb")
			yield* page.type(HtmlLocator.label("Words"), "Goodbye")
			yield* page.change(HtmlLocator.label("Words"), "Goodbye")
			yield* page.expect(HtmlLocator.role("button", { name: "Goodbye" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(read(board).find((each) => each.id === "title")?.content, "Goodbye")
	})

	it("reads a number typed alone as what its property measures in", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
			yield* page.change(HtmlLocator.label("Font size"), "56")
			yield* page.expect(HtmlLocator.label("Font size")).toHaveValue("56")
			yield* page.change(HtmlLocator.label("Line height"), "1.2")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepInclude(read(board).find((each) => each.id === "title")?.styles ?? {}, {
			"font-size": "56px",
			"line-height": "1.2",
		})
	})

	it("sets a box's padding two sides at a time, or each side by itself", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.change(HtmlLocator.label("Padding vertical"), "8")
			yield* page.change(HtmlLocator.label("Padding horizontal"), "16")
			yield* page.expect(HtmlLocator.label("Padding vertical")).toHaveValue("8")
			// split, a field for each side, each showing its own
			yield* page.click(HtmlLocator.role("button", { name: "Padding for each side" }))
			yield* page.expect(HtmlLocator.label("Padding top")).toHaveValue("8")
			yield* page.expect(HtmlLocator.label("Padding right")).toHaveValue("16")
			yield* page.change(HtmlLocator.label("Padding left"), "24")
			yield* page.expect(HtmlLocator.label("Padding left")).toHaveValue("24")
			// joined again, a pair that differs is shown as CSS writes two
			yield* page.click(HtmlLocator.role("button", { name: "Padding for each side" }))
			yield* page.expect(HtmlLocator.label("Padding horizontal")).toHaveValue("24px 16px")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepInclude(read(board).find((each) => each.id === "card")?.styles ?? {}, {
			"padding-top": "8px",
			"padding-right": "16px",
			"padding-bottom": "8px",
			"padding-left": "24px",
		})
	})

	it("draws a border given a width with no style as a solid one, and keeps a style it has", async () => {
		const { board, layer } = seeded()
		const card = () => read(board).find((each) => each.id === "card")?.styles ?? {}
		const border = HtmlLocator.role("region", { name: "Border" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.click(HtmlLocator.role("button", { name: "Add border" }))
			// its style taken away, so the width is what brings one
			yield* page.change(
				HtmlLocator.label("Style", { exact: true }).pipe(Locator.inside(border)),
				"",
			)
			yield* page.change(HtmlLocator.label("Border width").pipe(Locator.inside(border)), "2")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepInclude(card(), {
			...four("border-", "-width", "2px"),
			...four("border-", "-style", "solid"),
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.change(
				HtmlLocator.label("Style", { exact: true }).pipe(Locator.inside(border)),
				"dashed",
			)
			yield* page.change(HtmlLocator.label("Border color"), "red")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepInclude(card(), {
			...four("border-", "-style", "dashed"),
			...four("border-", "-color", "red"),
		})
	})

	it("gives a card a line under it alone, and an outline, with nothing typed as CSS", async () => {
		const { board, layer } = seeded()
		const card = () => read(board).find((each) => each.id === "card")?.styles ?? {}
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			const side = (name: string) => page.click(HtmlLocator.role("radio", { name }))
			const width = HtmlLocator.label("Border width")
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.click(HtmlLocator.role("button", { name: "Add border" }))
			yield* side("Bottom")
			yield* page.change(width, "3")
			// the sides differ: all together they are mixed, one by one each is its own
			yield* side("All")
			yield* page.expect(width).toHaveValue("")
			yield* page.expect(width).toHaveAttribute("placeholder", "Mixed")
			yield* side("Top")
			yield* page.expect(width).toHaveValue("1")
			yield* side("Bottom")
			yield* page.click(HtmlLocator.role("button", { name: "Only the bottom side" }))
			yield* side("Left")
			yield* page.expect(HtmlLocator.role("button", { name: "Add left border" })).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Add outline" }))
			yield* page.change(HtmlLocator.label("Outline width"), "2")
			yield* page.change(HtmlLocator.label("Outline offset"), "2")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(
			Object.fromEntries(
				Object.entries(card()).filter(([prop]) => /^(?:border|outline)-/u.test(prop)),
			),
			{
				"border-bottom-width": "3px",
				"border-bottom-style": "solid",
				"border-bottom-color": "#d4d4d8",
				"outline-width": "2px",
				"outline-style": "solid",
				"outline-color": "#18181b",
				"outline-offset": "2px",
			},
		)
	})

	it("carries the value a caption's drag starts from, as the layer keeps it, unit and all", async () => {
		// SEEN in a browser: a width of 140 dragged by 40 went to 1: the drag read the field's
		// text, 140 without its px, as a number between nothing and one
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			const size = HtmlLocator.role("region", { name: "Layout" })
			yield* page.change(Locator.inside(size, HtmlLocator.label("Width", { exact: true })), "140")
			yield* page.expect(Locator.inside(size, Locator.attr("data-from", "140px"))).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("keeps a layer's proportions as a side is scrubbed, as when it is typed", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			const size = HtmlLocator.role("region", { name: "Layout" })
			const side = (name: string) => Locator.inside(size, HtmlLocator.label(name, { exact: true }))
			yield* page.change(side("Width"), "200")
			yield* page.change(side("Height"), "100")
			yield* page.click(HtmlLocator.role("button", { name: "Keep proportions" }))
			// the width is the first number the caption of which is dragged: 200 to 300, then let go
			const caption = Locator.inside(size, Locator.text("W", { exact: true }))
			yield* page.mounted(caption, Scrub, { value: "250px", live: true })
			yield* page.mounted(caption, Scrub, { value: "300px", live: false })
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const styles = read(board).find((each) => each.id === "card")?.styles ?? {}
		assert.deepStrictEqual([styles["width"], styles["height"]], ["300px", "150px"])
	})

	it("keeps a layer's proportions as one side is typed, when asked to", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			const size = HtmlLocator.role("region", { name: "Layout" })
			const side = (name: string) => Locator.inside(size, HtmlLocator.label(name, { exact: true }))
			yield* page.change(side("Width"), "200")
			yield* page.change(side("Height"), "100")
			const sides = () => {
				const styles = read(board).find((each) => each.id === "card")?.styles ?? {}
				return [styles["width"], styles["height"]]
			}
			// each side is its own until asked
			yield* page.change(side("Width"), "300")
			assert.deepStrictEqual(sides(), ["300px", "100px"])
			yield* page.change(side("Width"), "200")
			const keep = HtmlLocator.role("button", { name: "Keep proportions" })
			yield* page.expect(keep.pipe(Locator.and(Locator.attr("aria-pressed", "false")))).toExist()
			yield* page.click(keep)
			yield* page.expect(keep.pipe(Locator.and(Locator.attr("aria-pressed", "true")))).toExist()
			yield* page.change(side("Width"), "300")
			assert.deepStrictEqual(sides(), ["300px", "150px"])
			yield* page.change(side("Height"), "75")
			assert.deepStrictEqual(sides(), ["150px", "75px"])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("shows what a layer is turned and shown at when nothing stores it: 0° and 100%", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page
				.expect(HtmlLocator.label("Rotation", { exact: true }))
				.toHaveAttribute("placeholder", "0°")
			yield* page
				.expect(HtmlLocator.label("Opacity", { exact: true }))
				.toHaveAttribute("placeholder", "100%")
			// one stored is shown as itself, not over by them
			yield* page.change(HtmlLocator.label("Opacity", { exact: true }), "50%")
			yield* page
				.expect(HtmlLocator.label("Opacity", { exact: true }))
				.toHaveAttribute("value", "50%")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// every field, once, with what a designer types into it: the CSS kept is what they meant
	it("keeps what a designer types into each field as the CSS they meant", async () => {
		const { board, layer } = seeded()
		// the layer, the field (inside a group where its caption is shared), what is typed, what is kept
		const rows: ReadonlyArray<
			readonly [string, string | null, string, string, Record<string, string>]
		> = [
			["card", "Layout", "Width", "320", { width: "320px" }],
			["card", "Layout", "Width", "50%", { width: "50%" }],
			["card", "Layout", "Height", "56", { height: "56px" }],
			["card", null, "Min width", "100", { "min-width": "100px" }],
			["card", null, "Max height", "1.5", { "max-height": "1.5px" }],
			["card", null, "Rotation", "45", { rotate: "45deg" }],
			["card", null, "Grow", "1", { "flex-grow": "1" }],
			[
				"card",
				null,
				"Padding vertical",
				"8 16",
				{ "padding-top": "8px", "padding-bottom": "16px" },
			],
			[
				"card",
				null,
				"Padding horizontal",
				"12",
				{ "padding-left": "12px", "padding-right": "12px" },
			],
			["card", null, "Background", "#fff", { "background-color": "#fff" }],
			["card", null, "Background", "red", { "background-color": "red" }],
			["card", "Radius", "Radius", "8", corners("8px")],
			["card", "Radius", "Radius", "50%", corners("50%")],
			["card", null, "Opacity", "0.5", { opacity: "0.5" }],
			["card", null, "Opacity", "50%", { opacity: "50%" }],
			["card", "Border", "Border width", "1", four("border-", "-width", "1px")],
			["card", null, "Border color", "red", four("border-", "-color", "red")],
			["title", null, "Font size", "56", { "font-size": "56px" }],
			["title", null, "Line height", "1.5", { "line-height": "1.5" }],
			["title", null, "Line height", "24", { "line-height": "24px" }],
			["title", null, "Letter spacing", "0.5", { "letter-spacing": "0.5px" }],
			["title", null, "Letter spacing", "-1", { "letter-spacing": "-1px" }],
			["title", null, "Color", "#fff", { color: "#fff" }],
		]
		const kept: Array<readonly [string, string, Record<string, string>]> = []
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			const pick = (id: string) =>
				page.click(HtmlLocator.role("button", { name: id === "card" ? "Card" : "Hello there" }))
			let picked = ""
			let limits = false
			for (const [id, group, label, typed] of rows) {
				if (id !== picked) {
					yield* pick(id)
					picked = id
					limits = false
				}
				// the limits are folded away until one is set or they are asked for
				if ((label.startsWith("Min ") || label.startsWith("Max ")) && !limits) {
					yield* page.click(HtmlLocator.role("button", { name: "Min and max sizes" }))
					limits = true
				}
				// a layer with no border shows its heading alone, until one is added
				if (label === "Border width") {
					yield* page.click(HtmlLocator.role("button", { name: "Add border" }))
				}
				const field = HtmlLocator.label(label, { exact: true })
				yield* page.change(
					group === null
						? field
						: field.pipe(Locator.inside(HtmlLocator.role("region", { name: group }))),
					typed,
				)
				const styles = read(board).find((each) => each.id === id)?.styles ?? {}
				kept.push([label, typed, styles])
			}
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const wrong = rows.flatMap(([, , label, typed, wanted], index) => {
			const styles = kept[index]?.[2] ?? {}
			const off = Object.entries(wanted).filter(([prop, value]) => styles[prop] !== value)
			return off.length === 0
				? []
				: [
						`${label} ${typed}: ${off.map(([prop, value]) => `${prop} ${styles[prop] ?? "(none)"}, not ${value}`).join("; ")}`,
					]
		})
		assert.deepStrictEqual(wrong, [])
	})

	it("sets a text in italic and balances its lines", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
			yield* page.change(HtmlLocator.label("Italic"), "italic")
			yield* page.change(HtmlLocator.label("Wrap"), "balance")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepInclude(read(board).find((each) => each.content === "Hello there")?.styles ?? {}, {
			"font-style": "italic",
			"text-wrap": "balance",
		})
	})

	it("turns a gradient pasted where a color goes into that gradient, a circle one staying a circle", async () => {
		const { board, layer } = seeded()
		const card = () => read(board).find((each) => each.id === "card")?.styles
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.change(
				HtmlLocator.label("Background"),
				"radial-gradient(circle closest-side at 30% 70%, #ff0000, #0000ff)",
			)
			// SEEN: it was kept as the color's text, and the frame was drawn with nothing
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.isUndefined(card()?.["background-color"])
		const image = card()?.["background-image"] ?? ""
		assert.match(image, /^radial-gradient\(circle closest-side at 30% 70%/u)
	})

	it("refuses what is no color at the field, in words, and keeps what was there", async () => {
		const { board, layer } = seeded()
		const background = () =>
			read(board).find((each) => each.id === "card")?.styles["background-color"]
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.change(HtmlLocator.label("Background"), "banana")
			yield* page.expect(Locator.text(NOT_A_COLOUR)).toExist()
			// the field is what is kept, not what was typed
			yield* page.expect(HtmlLocator.label("Background")).toHaveValue("#ffffff")
			// a color typed next is taken, and the words go
			yield* page.change(HtmlLocator.label("Background"), "#112233")
			yield* page.expect(Locator.text(NOT_A_COLOUR)).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(background(), "#112233")
	})

	it("says of a field that holds what is no color that it is drawn as nothing", () => {
		assert.isUndefined(colourFault("#ff6347"))
		assert.isUndefined(colourFault("var(--ink)"))
		assert.isUndefined(colourFault(""))
		assert.strictEqual(colourFault("radial-gradient(circle, red, blue)"), NOT_COLOUR_DRAWN)
		assert.strictEqual(colourFault("banana"), NOT_COLOUR_DRAWN)
	})

	it("keeps a color in the notation it was written in, and writes it in another when asked", async () => {
		const { board, layer } = seeded()
		const background = () =>
			read(board).find((each) => each.id === "card")?.styles["background-color"]
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.change(HtmlLocator.label("Background"), "oklch(62% 0.19 250)")
			yield* page.click(HtmlLocator.role("button", { name: "Pick background" }))
			yield* page.expect(HtmlLocator.label("Chroma")).toHaveValue("0.19")
			// a number of it, then a whole color typed over it
			yield* page.type(HtmlLocator.label("Chroma"), "0.1")
			yield* page.keydown(HtmlLocator.label("Chroma"), "Enter")
			yield* page.expect(HtmlLocator.label("Background")).toHaveValue("oklch(62% 0.1 250)")
			yield* page.change(HtmlLocator.label("Color format"), "p3")
			yield* page
				.expect(HtmlLocator.role("radio", { name: "P3" }))
				.toHaveAttribute("aria-checked", "true")
			yield* page.type(HtmlLocator.label("Red"), "tomato")
			yield* page.keydown(HtmlLocator.label("Red"), "Enter")
			yield* page.expect(HtmlLocator.label("Background")).toHaveValue("#ff6347")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(background(), "#ff6347")
	})

	it("puts a color picked off the screen on what is selected, by I", async () => {
		const { board, layer } = seeded()
		const styleOf = (id: string, prop: string) =>
			read(board).find((each) => each.id === id)?.styles[prop]
		globalThis.EyeDropper = class {
			open = () => Promise.resolve({ sRGBHex: "#AA3311" })
		}
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.press("i")
			yield* page.expect(HtmlLocator.label("Background")).toHaveValue("#aa3311")
			globalThis.EyeDropper = undefined
			yield* page.press("i")
			yield* page.expect(HtmlLocator.label("Background")).toHaveValue("#aa3311")
		}).pipe(
			Effect.ensuring(
				Effect.sync(() => {
					globalThis.EyeDropper = undefined
				}),
			),
			Effect.scoped,
			Effect.provide(layer),
			Effect.runPromise,
		)
		assert.strictEqual(styleOf("card", "background-color"), "#aa3311")
	})

	it("gives a frame a gradient, and changes a stop's color", async () => {
		const { board, layer } = seeded()
		const card = () => read(board).find((each) => each.id === "card")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			// its color turned into a gradient, which starts from that color
			yield* page.click(HtmlLocator.role("button", { name: "Pick background" }))
			yield* page.change(HtmlLocator.label("Background type"), "Linear")
			yield* page.expect(HtmlLocator.label("Fill 1 stop 2 color")).toHaveValue("#3b82f6")
			yield* page.change(HtmlLocator.label("Fill 1 stop 2 color"), "#22aa55")
			yield* page.expect(HtmlLocator.label("Fill 1 stop 2 color")).toHaveValue("#22aa55")
			yield* page.change(HtmlLocator.label("Fill 1 angle"), "90")
			yield* page.expect(HtmlLocator.label("Fill 1 angle")).toHaveValue("90")
			// one more stop where its bar is pressed, moved by its number, and taken away again
			yield* page.mounted(GradientBarTrack, { _tag: "Added", at: 50 })
			yield* page.expect(HtmlLocator.label("Fill 1 stop 2 place")).toHaveValue("50")
			yield* page.change(HtmlLocator.label("Fill 1 stop 2 place"), "30")
			yield* page.expect(HtmlLocator.label("Fill 1 stop 2 place")).toHaveValue("30")
			yield* page.click(HtmlLocator.role("button", { name: "Remove fill 1 stop 2" }))
			yield* page.expect(HtmlLocator.label("Fill 1 stop 3 place")).toHaveCount(0)
			yield* page.change(HtmlLocator.label("Fill 1 color space"), "oklab")
			// its end carried on the canvas to the middle of the card, then back to the edge
			yield* page.mounted(Track, {
				_tag: "Measured",
				box: { x: 0, y: 0, width: 200, height: 100 },
				lie: { width: 200, height: 100, turn: 0 },
			})
			const carried = { from: card()?.styles["background-image"] ?? "", pull: "end" } as const
			yield* page.mounted(GradientPullTrack, { ...carried, x: 100, y: 50, live: true })
			yield* page.expect(HtmlLocator.label("Fill 1 stop 2 place")).toHaveValue("50")
			yield* page.mounted(GradientPullTrack, { ...carried, x: 200, y: 50, live: false })
			yield* page.expect(HtmlLocator.label("Fill 1 stop 2 place")).toHaveValue("100")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(
			card()?.styles["background-image"],
			"linear-gradient(90deg in oklab, #ffffff 0%, #22aa55 100%)",
		)
	})

	it("stacks a layer's fills, and hides, carries and takes away one of them", async () => {
		const { board, layer } = seeded()
		const card = () => read(board).find((each) => each.id === "card")?.styles ?? {}
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.click(HtmlLocator.role("button", { name: "Add fill" }))
			yield* page.change(HtmlLocator.label("Fill 1"), "#ff000080")
			yield* page.expect(HtmlLocator.label("Background")).toHaveValue("#ffffff")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepInclude(card(), {
			"background-color": "#ffffff",
			"background-image": "linear-gradient(#ff000080, #ff000080)",
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.click(HtmlLocator.role("button", { name: "Hide fill 1" }))
			yield* page.expect(HtmlLocator.role("button", { name: "Show fill 1" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(card()["background-size"], "0px 3px")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.click(HtmlLocator.role("button", { name: "Show fill 1" }))
			yield* page.mounted(ListDrag, { from: 0, to: 1 })
			yield* page.expect(HtmlLocator.label("Background")).toHaveValue("#ff000080")
			yield* page.click(HtmlLocator.role("button", { name: "Remove fill 1" }))
			yield* page.expect(HtmlLocator.role("button", { name: "Remove fill 1" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepInclude(card(), { "background-color": "#ff000080" })
		assert.notProperty(card(), "background-image")
		assert.notProperty(card(), "background-size")
	})

	it("paints a text with a gradient by its letters, and by its color again without one", async () => {
		const { board, layer } = seeded()
		const title = () => read(board).find((each) => each.id === "title")?.styles ?? {}
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
			yield* page.click(HtmlLocator.role("button", { name: "Pick color" }))
			yield* page.change(HtmlLocator.label("Color type"), "Radial")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepInclude(title(), {
			"background-image": "radial-gradient(50% 50% at 50% 50%, red 0%, #3b82f6 100%)",
			"background-clip": "text",
			color: "transparent",
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
			yield* page.click(HtmlLocator.role("button", { name: "Edit fill 1" }))
			yield* page.change(HtmlLocator.label("Fill 1 type"), "Solid")
			// the picker, which has a color field of its own, closed again
			yield* page.click(HtmlLocator.role("button", { name: "Pick color" }))
			yield* page.expect(HtmlLocator.label("Color")).toHaveValue("red")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(title(), { color: "red", "font-size": "20px" })
	})

	it("changes a color of the selection everywhere it is used, as one edit", async () => {
		const { board, layer } = seeded()
		board.designs.edit(
			"f",
			0,
			[{ id: "o9", _tag: "SetStyle", layer: "card", prop: "outline-color", value: "#ff0000" }],
			person(BEA, 9),
		)
		const colors = () =>
			["card", "title"].map((id) => {
				const styles = read(board).find((each) => each.id === id)?.styles
				return styles?.["outline-color"] ?? styles?.["color"]
			})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.change(HtmlLocator.label("Selection color 1", { exact: true }), "#0000ff")
			assert.deepStrictEqual(colors(), ["#0000ff", "#0000ff"])
			yield* page.change(HtmlLocator.label("Selection color 1", { exact: true }), "banana")
			yield* page.expect(Locator.text("That value can't be used there.")).toExist()
			yield* page.press("z", { code: "KeyZ", meta: true })
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(colors(), ["#ff0000", "red"])
	})

	it("shows the styles a bot drew that no field is for, changes one, adds one and refuses one", async () => {
		const { board, layer } = seeded()
		const card = () => read(board).find((each) => each.id === "card")?.styles ?? {}
		board.designs.edit(
			"f",
			0,
			[
				{ id: "o9", _tag: "SetStyle", layer: "card", prop: "margin-top", value: "12px" },
				{ id: "o10", _tag: "SetStyle", layer: "card", prop: "aspect-ratio", value: "16/9" },
			],
			person(BEA, 9),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.expect(HtmlLocator.label("margin-top", { exact: true })).toHaveValue("12px")
			yield* page.change(HtmlLocator.label("aspect-ratio"), "4/3")
			yield* page.click(HtmlLocator.role("button", { name: "Remove margin-top" }))
			yield* page.change(HtmlLocator.label("Add a style"), "z-index: 2")
			yield* page.expect(HtmlLocator.label("z-index")).toHaveValue("2")
			yield* page.change(HtmlLocator.label("Add a style"), "position: sticky")
			yield* page.expect(Locator.text("That value can't be used there.")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepInclude(card(), { "aspect-ratio": "4/3", "z-index": "2" })
		assert.isUndefined(card()["margin-top"])
	})

	it("underlines a text, strokes its letters and cuts it after three lines", async () => {
		const { board, layer } = seeded()
		const title = () => read(board).find((each) => each.id === "title")?.styles ?? {}
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
			yield* page.click(HtmlLocator.role("button", { name: "Add underline" }))
			yield* page.change(HtmlLocator.label("Underline offset"), "4")
			yield* page.change(HtmlLocator.label("Skip ink"), "none")
			yield* page.click(HtmlLocator.role("button", { name: "Add stroke" }))
			yield* page.change(HtmlLocator.label("Order"), "stroke")
			yield* page.change(HtmlLocator.label("Max lines"), "3")
			yield* page.expect(HtmlLocator.label("Max lines")).toHaveValue("3")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepInclude(title(), {
			"text-decoration-line": "underline",
			"text-underline-offset": "4px",
			"text-decoration-skip-ink": "none",
			"-webkit-text-stroke-width": "1px",
			"paint-order": "stroke",
			display: "-webkit-box",
			"-webkit-line-clamp": "3",
			"overflow-y": "hidden",
		})
	})

	it("lists a layer's filters, hides a shadow, blends it, and shadows a text's letters", async () => {
		const { board, layer } = seeded()
		const stylesOf = (id: string) => read(board).find((each) => each.id === id)?.styles ?? {}
		board.designs.edit(
			"f",
			0,
			[
				{
					id: "o9",
					_tag: "SetStyle",
					layer: "card",
					prop: "filter",
					value: "blur(4px) saturate(120%)",
				},
			],
			person(BEA, 9),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			// what an agent wrote, a row for each
			yield* page.expect(HtmlLocator.label("Filter 1 blur")).toExist()
			yield* page.expect(HtmlLocator.label("Filter 1 amount")).toHaveValue("4")
			yield* page.expect(HtmlLocator.label("Filter 2 amount")).toHaveValue("120")
			yield* page.click(HtmlLocator.role("button", { name: "Hide filter 1" }))
			yield* page.click(HtmlLocator.role("button", { name: "Add shadow" }))
			yield* page.click(HtmlLocator.role("button", { name: "Hide shadow 1" }))
			yield* page.expect(HtmlLocator.label("Shadow 1 color")).toHaveValue("#00000026")
			yield* page.change(
				HtmlLocator.label("Blending", { exact: true }).pipe(
					Locator.inside(HtmlLocator.role("region", { name: "Blending" })),
				),
				"color-burn",
			)
			yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
			yield* page.expect(HtmlLocator.role("button", { name: "Add inner shadow" })).toHaveCount(0)
			yield* page.click(HtmlLocator.role("button", { name: "Add shadow" }))
			yield* page.expect(HtmlLocator.label("Shadow 1 spread")).toHaveCount(0)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepInclude(stylesOf("card"), {
			filter: "blur(calc(0 * 4px)) saturate(120%)",
			"box-shadow": "0 4px 12px 0 color-mix(in srgb, #00000026 0%, transparent)",
			"mix-blend-mode": "color-burn",
		})
		assert.strictEqual(stylesOf("title")["text-shadow"], "0 4px 12px #00000026")
	})

	it("gives a frame shadows, changes one, and takes one away", async () => {
		const { board, layer } = seeded()
		const card = () => read(board).find((each) => each.id === "card")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.click(HtmlLocator.role("button", { name: "Add shadow" }))
			yield* page.expect(HtmlLocator.label("Shadow 1 blur")).toHaveValue("12")
			yield* page.change(HtmlLocator.label("Shadow 1 y"), "8")
			yield* page.click(HtmlLocator.role("button", { name: "Add shadow" }))
			yield* page.change(HtmlLocator.label("Shadow 2 color"), "#ff0000")
			yield* page.expect(HtmlLocator.label("Shadow 2 color")).toHaveValue("#ff0000")
			// a blur below nothing is not a shadow: what is kept stays as it was
			yield* page.change(HtmlLocator.label("Shadow 2 blur"), "-3")
			yield* page.click(HtmlLocator.role("button", { name: "Remove shadow 1" }))
			yield* page.expect(HtmlLocator.label("Shadow 2 color")).toHaveCount(0)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(card()?.styles["box-shadow"], "0 4px 12px 0 #ff0000")
		// a shadow the inspector cannot read is written as CSS
		board.designs.edit(
			"f",
			0,
			[{ id: "o9", _tag: "SetStyle", layer: "card", prop: "box-shadow", value: "1em 1em red" }],
			person(BEA, 10),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.expect(HtmlLocator.role("button", { name: "Add shadow" })).toHaveCount(0)
			yield* page.expect(Locator.attr("value", "1em 1em red")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("lists the components, and puts an instance of one on the page from the list", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			const list = HtmlLocator.role("region", { name: "Components" })
			// none yet: no list to look at
			yield* page.expect(list).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.click(HtmlLocator.role("button", { name: "Make component" }))
			yield* page.expect(list).toExist()
			yield* page.expect(canvasText("Hello there")).toHaveCount(1)
			const insert = HtmlLocator.role("button", { name: "Insert Card" })
			yield* page.click(insert.pipe(Locator.inside(list)))
			yield* page.expect(canvasText("Hello there")).toHaveCount(2)
			yield* page.click(insert.pipe(Locator.inside(list)))
			yield* page.expect(canvasText("Hello there")).toHaveCount(3)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const instances = read(board).filter((each) => each.master === "card" && !each.deleted)
		assert.strictEqual(instances.length, 2)
		// each on the page itself, one not on the other
		assert.isTrue(instances.every((each) => each.parent === null))
		assert.notStrictEqual(instances[0]?.styles.left, undefined)
		assert.notStrictEqual(
			`${instances[0]?.styles.left} ${instances[0]?.styles.top}`,
			`${instances[1]?.styles.left} ${instances[1]?.styles.top}`,
		)
	})

	it("makes a frame a component, puts an instance beside it with its own words, and detaches it", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.click(HtmlLocator.role("button", { name: "Make component" }))
			yield* page.click(HtmlLocator.role("button", { name: "Create instance" }))
			yield* page.expect(Locator.text("Instance of Card")).toExist()
			// the instance is drawn as the card: its words twice on the canvas
			yield* page.expect(canvasText("Hello there")).toHaveCount(2)
			// its own words for the card's text, the card's own left as they are
			yield* page.change(HtmlLocator.label("Text"), "Hi again")
			yield* page.expect(canvasText("Hi again")).toExist()
			yield* page.expect(canvasText("Hello there")).toHaveCount(1)
			// duplicated, it is another instance with the same words
			yield* page.mounted(Track, { _tag: "PressedDuplicate" })
			yield* page.expect(canvasText("Hi again")).toHaveCount(2)
			// and another from the instance itself, with no going back to the component for it
			yield* page.click(HtmlLocator.role("button", { name: "Create another" }))
			yield* page.expect(canvasText("Hi again")).toHaveCount(3)
			yield* page.click(HtmlLocator.role("button", { name: "Detach instance" }))
			yield* page.expect(Locator.text("Make component")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const layers = read(board)
		assert.isTrue(layers.find((each) => each.id === "card")?.component)
		// the two before it stay instances; the one made last, detached, is a plain frame
		assert.strictEqual(layers.filter((each) => each.master === "card").length, 2)
		const instance = layers.find(
			(each) => each.name === "Card" && each.id !== "card" && each.master === null,
		)
		// detached: a plain frame with the card's look, holding a copy of the text with its words
		assert.strictEqual(instance?.master, null)
		assert.strictEqual(instance?.content, "")
		assert.deepStrictEqual(instance?.styles, { display: "flex", "background-color": "#ffffff" })
		const copy = layers.find((each) => each.parent === instance?.id && !each.deleted)
		assert.strictEqual(copy?.content, "Hi again")
		assert.deepStrictEqual(copy?.styles, { color: "red", "font-size": "20px" })
	})

	it("asks before a component with instances stops being one, and detaches them all on a yes", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.click(HtmlLocator.role("button", { name: "Make component" }))
			const insert = HtmlLocator.role("button", { name: "Insert Card" })
			yield* page.click(
				insert.pipe(Locator.inside(HtmlLocator.role("region", { name: "Components" }))),
			)
			// the component picked again, stopping is asked about while an instance draws it
			yield* page.click(HtmlLocator.role("button", { name: "Go to component" }))
			yield* page.click(HtmlLocator.role("button", { name: "Stop being a component" }))
			const dialog = HtmlLocator.role("dialog", { name: "Stop Card being a component?" })
			yield* page.expect(dialog).toExist()
			// no is first: nothing has changed
			yield* page.click(Locator.inside(dialog, HtmlLocator.role("button", { name: "Cancel" })))
			yield* page.expect(dialog).toBeAbsent()
			assert.strictEqual(read(board).find((each) => each.id === "card")?.component, true)
			// yes: the instance is a plain frame that looks the same, and the card is plain too
			yield* page.click(HtmlLocator.role("button", { name: "Stop being a component" }))
			yield* page.expect(dialog).toExist()
			yield* page.click(
				Locator.inside(dialog, HtmlLocator.role("button", { name: "Detach them and stop" })),
			)
			yield* page.expect(Locator.text("Make component")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const layers = read(board)
		assert.strictEqual(layers.find((each) => each.id === "card")?.component, false)
		const instances = layers.filter((each) => each.master === "card" && !each.deleted)
		assert.deepStrictEqual(instances, [])
		// the instance went, and a plain frame with the card's look is there in its place
		// the instance itself went plain, keeping its id: the card's look and a copy of its text
		const plain = layers.find(
			(each) => each.master === null && each.id !== "card" && each.name === "Card",
		)
		assert.isDefined(plain)
		assert.deepStrictEqual(plain?.styles, {
			display: "flex",
			"background-color": "#ffffff",
			left: "8px",
			top: "16px",
		})
		const copy = layers.find((each) => each.parent === plain?.id && !each.deleted)
		assert.strictEqual(copy?.content, "Hello there")
		// one undo puts it back: the same frame draws the card again, holding nothing of its own
		const line = board.history("doc", "f").findLast((each) => each.field === "canvas")
		board.undo(line?.seq ?? 0, person(BEA, 7), "k-stop-undo")
		const again = read(board)
		assert.strictEqual(again.find((each) => each.id === "card")?.component, true)
		const instanced = again.find((each) => each.id === plain?.id)
		assert.strictEqual(instanced?.master, "card")
		assert.isUndefined(again.find((each) => each.parent === plain?.id && !each.deleted))
	})

	it("lists what an instance changed of its component, and resets one part or all", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.click(HtmlLocator.role("button", { name: "Make component" }))
			yield* page.click(HtmlLocator.role("button", { name: "Create instance" }))
			yield* page.expect(Locator.text("Instance of Card")).toExist()
			// the instance's own words for the card's text: an override on the label part
			yield* page.change(HtmlLocator.label("Text"), "Hi again")
			yield* page.expect(canvasText("Hi again")).toExist()
			yield* page.expect(canvasText("Hi again")).toExist()
			// the changes are listed, and the cross takes the words back
			yield* page.expect(Locator.text("words")).toExist()
			const overrides = HtmlLocator.role("region", { name: "Overrides" })
			yield* page.expect(Locator.inside(overrides, Locator.text("title"))).toExist()
			yield* page.click(
				Locator.inside(overrides, HtmlLocator.role("button", { name: "Reset title" })),
			)
			yield* page.expect(canvasText("Hello there")).toExist()
			yield* page.expect(overrides).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const layers = read(board)
		const use = layers.find((each) => each.master === "card")
		assert.isDefined(use)
		assert.deepStrictEqual(
			layers.filter((each) => each.id === use?.id).flatMap((each) => Object.keys(each.parts ?? {})),
			[],
		)
	}, 30_000)

	it("makes a layer fill its frame, then fit its words, then as wide as is typed", async () => {
		const { board, layer } = seeded()
		const title = () => read(board).find((each) => each.id === "title")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
			yield* page.change(HtmlLocator.label("Width sizing"), "fill")
			yield* page
				.expect(
					Locator.inside(
						HtmlLocator.label("Width sizing"),
						HtmlLocator.role("option", { name: "Fill" }),
					),
				)
				.toHaveAttribute("selected", "")
			// the least width filling sets is its own: no limit is said to be set
			yield* page.expect(HtmlLocator.label("Min width")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		// the card lays out in a row: filling its width is growing into the space left
		assert.deepStrictEqual(title()?.styles, {
			color: "red",
			"font-size": "20px",
			"flex-grow": "1",
			"flex-basis": "0",
			"min-width": "0",
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
			yield* page.change(HtmlLocator.label("Width sizing"), "fit")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(title()?.styles, {
			color: "red",
			"font-size": "20px",
			width: "fit-content",
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			const canvas = HtmlLocator.role("application", { name: "Canvas" })
			const width = HtmlLocator.label("Width", { exact: true })
			yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
			yield* page.mounted(Track, {
				_tag: "Measured",
				box: { x: 0, y: 0, width: 90.4, height: 24 },
				lie: { width: 90.4, height: 24, turn: 0 },
			})
			// what it fits is greyed in the field: it is drawn so wide, and has no width of its own
			yield* page.expect(width).toHaveValue("")
			yield* page.expect(width).toHaveAttribute("placeholder", "90")
			// the keys size it both ways at once
			yield* page.keydown(canvas, "Ï", { code: "KeyF", meta: true, alt: true, shift: true })
			assert.deepInclude(title()?.styles, { "flex-grow": "1", "align-self": "stretch" })
			// a percentage typed is a share of its frame, and it no longer fills it
			yield* page.change(width, "50%")
			assert.strictEqual(title()?.styles["width"], "50%")
			assert.isUndefined(title()?.styles["flex-grow"])
			yield* page
				.expect(
					Locator.inside(
						HtmlLocator.label("Width sizing"),
						HtmlLocator.role("option", { name: "Relative" }),
					),
				)
				.toHaveAttribute("selected", "")
			yield* page.expect(width).toHaveValue("50")
			yield* page.change(width, "40")
			assert.strictEqual(title()?.styles["width"], "40%")
			yield* page.keydown(canvas, "‰", { code: "KeyR", meta: true, alt: true, shift: true })
			assert.deepInclude(title()?.styles, { width: "fit-content", height: "fit-content" })
			assert.isUndefined(title()?.styles["align-self"])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("adds a text into the selected frame, selects it, and deletes it with the key", async () => {
		const { board, layer } = seeded()
		const inCard = () =>
			read(board)
				.filter((each) => each.parent === "card")
				.map((each) => each.content)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.click(HtmlLocator.role("button", { name: "Add text" }))
			yield* page.click(HtmlLocator.role("button", { name: "Add text" }))
			// the new text is selected: the inspector shows its words
			yield* page.expect(HtmlLocator.label("Words")).toHaveValue("Text")
			assert.deepStrictEqual(inCard(), ["Hello there", "Text"])
			// the new text opens to be written in; left as it is, as Escape leaves it
			const fresh =
				read(board).find((each) => each.kind === "text" && each.id !== "title")?.id ?? ""
			yield* page.mounted(TypeWords, { _tag: "ClosedText", layer: fresh, content: "Text" })
			yield* page.keydown(HtmlLocator.role("application", { name: "Canvas" }), "Backspace")
			yield* page.expect(Locator.text("Select a layer to see and change its styles.")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(inCard(), ["Hello there"])
	})

	it("goes along the layers list with up and down, picking each row and focusing it", async () => {
		const { layer } = seeded()
		const row = layerRow
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(row("Card"))
			// down: the row under it, the text inside the card, is picked and takes the focus
			yield* page.keydown(row("Card"), "ArrowDown")
			yield* page.expect(row("Hello there")).toHaveAttribute("aria-pressed", "true")
			yield* page.expect(row("Card")).toHaveAttribute("aria-pressed", "false")
			yield* page.expectMount(row("Hello there"), FocusRow({ want: true }))
			// the last row: down goes nowhere, and the key is not the canvas's
			yield* page.keydown(row("Hello there"), "ArrowDown")
			yield* page.expect(row("Hello there")).toHaveAttribute("aria-pressed", "true")
			yield* page.keydown(row("Hello there"), "ArrowUp")
			yield* page.expect(row("Card")).toHaveAttribute("aria-pressed", "true")
			yield* page.expectMount(row("Card"), FocusRow({ want: true }))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("answers the canvas's keys on a layer picked in the layers list", async () => {
		const { board, layer } = seeded()
		const live = () => read(board).filter((each) => !each.deleted)
		const row = layerRow
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(row("Hello there"))
			// the row keeps the focus, and the key is the canvas's: the layer goes
			yield* page.keydown(row("Hello there"), "Backspace")
			yield* page.expect(row("Hello there")).toBeAbsent()
			yield* page.click(row("Card"))
			// ⌘D copies it
			yield* page.keydown(row("Card"), "d", { code: "KeyD", meta: true })
			// a key the canvas has no use for is the row's own, as Tab moving on
			yield* page.keydown(
				row("Card").pipe(Locator.and(Locator.attr("aria-pressed", "true"))),
				"Tab",
				{
					code: "Tab",
				},
			)
			yield* page.expectIgnored()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.notInclude(
			live().map((each) => each.content),
			"Hello there",
		)
		assert.strictEqual(live().filter((each) => each.parent === null).length, 2)
	})

	it("sets the picked layer's opacity by a digit, 0 for all of it", async () => {
		const { board, layer } = seeded()
		const opacity = () => read(board).find((each) => each.id === "title")?.styles["opacity"]
		const canvas = HtmlLocator.role("application", { name: "Canvas" })
		const seen: Array<string | undefined> = []
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
			yield* page.keydown(canvas, "5", { code: "Digit5" })
			seen.push(opacity())
			yield* page.keydown(canvas, "0", { code: "Digit0" })
			seen.push(opacity())
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(seen, ["0.5", undefined])
	})

	it("makes the picked text italic, underlined, centred and bigger by its keys, and italic again undoes", async () => {
		const { board, layer } = seeded()
		const styles = () => read(board).find((each) => each.id === "title")?.styles ?? {}
		const canvas = HtmlLocator.role("application", { name: "Canvas" })
		const seen: Array<Record<string, string>> = []
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
			yield* page.mounted(Track, {
				_tag: "Computed",
				values: { "font-size": "20px", "font-style": "normal" },
			})
			yield* page.keydown(canvas, "i", { code: "KeyI", meta: true })
			yield* page.keydown(canvas, "u", { code: "KeyU", meta: true })
			yield* page.keydown(canvas, "†", { code: "KeyT", meta: true, alt: true })
			yield* page.keydown(canvas, ">", { code: "Period", meta: true, shift: true })
			seen.push({ ...styles() })
			yield* page.keydown(canvas, "i", { code: "KeyI", meta: true })
			seen.push({ ...styles() })
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(seen[0]?.["font-style"], "italic")
		assert.strictEqual(seen[0]?.["text-decoration-line"], "underline")
		assert.strictEqual(seen[0]?.["text-align"], "center")
		assert.strictEqual(seen[0]?.["font-size"], "21px")
		assert.isUndefined(seen[1]?.["font-style"])
	})

	it("adds a frame, a text, a rectangle and an ellipse by their letters, with focus anywhere but a field", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(Locator.text("Hello there")).toExist()
			yield* page.press("f")
			yield* page.press("f")
			yield* page.expect(HtmlLocator.role("button", { name: "Frame 2" })).toExist()
			// the text tool is taken in hand, then pressed again to add it at once
			yield* page.press("t")
			yield* page.press("t")
			yield* page.expect(HtmlLocator.label("Words")).toHaveValue("Text")
			// the new text opens to be written in; left as it is, as Escape leaves it
			const fresh =
				read(board).find((each) => each.kind === "text" && each.id !== "title")?.id ?? ""
			yield* page.mounted(TypeWords, { _tag: "ClosedText", layer: fresh, content: "Text" })
			yield* page.press("r")
			yield* page.press("r")
			yield* page.press("o")
			yield* page.press("o")
			yield* page.expect(HtmlLocator.role("button", { name: "Ellipse" })).toExist()
			// with ⌘ the letter is the browser's
			yield* page.press("f", { meta: true })
			yield* page.expectIgnored()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const live = read(board).filter((each) => !each.deleted)
		assert.strictEqual(live.filter((each) => each.parent === null).length, 2)
		assert.strictEqual(
			live.filter((each) => each.kind === "text" && each.content === "Text").length,
			1,
		)
		assert.strictEqual(live.filter((each) => each.name === "Rectangle").length, 1)
		const ellipse = live.find((each) => each.name === "Ellipse")
		assert.strictEqual(ellipse?.styles["border-top-left-radius"], "50%")
	})

	it("moves the selected layer back among the layers beside it, and adds a page", async () => {
		const { board, layer } = seeded()
		const inCard = () =>
			read(board)
				.filter((each) => each.parent === "card" && !each.deleted)
				.toSorted((one, other) => (one.place < other.place ? -1 : 1))
				.map((each) => each.content)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.click(HtmlLocator.role("button", { name: "Add text" }))
			yield* page.click(HtmlLocator.role("button", { name: "Add text" }))
			yield* page.expect(HtmlLocator.label("Words")).toHaveValue("Text")
			assert.deepStrictEqual(inCard(), ["Hello there", "Text"])
			// its words are closed: the canvas's keys are its own again
			const fresh = read(board).find((each) => each.content === "Text")?.id ?? ""
			yield* page.mounted(TypeWords, { _tag: "ClosedText", layer: fresh, content: "Text" })
			yield* page.mounted(Track, {
				_tag: "PressedStageKey",
				key: "[",
				code: "BracketLeft",
				mod: false,
				shift: false,
				alt: false,
			})
			yield* page.click(HtmlLocator.role("button", { name: "Add a page" }))
			// the new page is shown, and it is empty
			yield* page.expect(HtmlLocator.role("button", { name: "Page 2" })).toExist()
			yield* page.expect(Locator.text("Nothing on this page yet.")).toExist()
			// a wider screen adds a frame from here; a phone, which only looks, says where to add
			yield* page.expect(HtmlLocator.role("button", { name: "Add a frame" })).toExist()
			yield* page.expect(Locator.text("Add to it on a wider screen.")).toExist()
			// SEEN at 390: an empty design gave a phone nothing to do. The one thing it can: take the
			// link to where it can be drawn on
			const links: Array<string> = []
			vi.stubGlobal("location", new URL("https://kira.test/"))
			vi.stubGlobal("navigator", {
				clipboard: { writeText: (text: string) => Promise.resolve(void links.push(text)) },
			})
			yield* page.click(HtmlLocator.role("button", { name: "Copy link to open it on a computer" }))
			yield* page.expect(Locator.text("Copied the link to this design")).toExist()
			vi.unstubAllGlobals()
			assert.deepStrictEqual(links, ["https://kira.test/design/f"])
			// SEEN as a newcomer: it said only "Add a frame". The keys that draw, and that a picture
			// pastes or drops, are said as the whiteboard's empty page says them
			for (const key of ["F", "R", "O", "T"]) {
				yield* page.expect(Locator.and(Locator.tag("kbd"), Locator.text(key))).toExist()
			}
			yield* page.expect(Locator.text(EMPTY_PASTE)).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(inCard(), ["Text", "Hello there"])
	})

	it("picks a color from the picker: a typed hex is kept on the board", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.click(HtmlLocator.role("button", { name: "Pick background" }))
			yield* page.type(HtmlLocator.label("Hex"), "ff8800")
			yield* page.keydown(HtmlLocator.label("Hex"), "Enter")
			yield* page.expect(HtmlLocator.label("Background")).toHaveValue("#ff8800")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(
			read(board).find((each) => each.id === "card")?.styles["background-color"],
			"#ff8800",
		)
	})

	// the sections a frame with nothing added to it shows: those it has, then a heading for each it
	// could have, with no field until "+" is pressed
	it("shows a layer's sections in order, and one it has nothing of as its heading alone", async () => {
		const { board, layer } = seeded()
		const bare = ["Outline", "Border", "Shadow", "Inner shadow", "Filters"]
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			for (const name of ["Layer", "Layout", "Radius", "Blending", "Fill", ...bare]) {
				yield* page.expect(region(name)).toExist()
			}
			for (const name of bare) {
				yield* page.expect(fieldsIn(name)).toHaveCount(0)
			}
			yield* page.expect(region("Text")).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Add outline" }))
			yield* page.expect(HtmlLocator.label("Outline width")).toHaveValue("1")
			yield* page.click(HtmlLocator.role("button", { name: "Add inner shadow" }))
			yield* page.click(HtmlLocator.role("button", { name: "Add shadow" }))
			yield* page.change(HtmlLocator.label("Inner shadow 1 blur"), "3")
			yield* page.expect(HtmlLocator.label("Shadow 1 blur", { exact: true })).toHaveValue("12")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const card = () => read(board).find((each) => each.id === "card")?.styles ?? {}
		assert.strictEqual(card()["box-shadow"], "inset 0 4px 3px 0 #00000026, 0 4px 12px 0 #00000026")
		assert.deepInclude(card(), { "outline-width": "1px", "outline-style": "solid" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.click(HtmlLocator.role("button", { name: "Remove outline" }))
			yield* page.expect(fieldsIn("Outline")).toHaveCount(0)
			yield* page.click(HtmlLocator.role("button", { name: "Flip left to right" }))
			yield* page.click(HtmlLocator.role("button", { name: "Rotate 90°" }))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.notProperty(card(), "outline-width")
		assert.deepInclude(card(), { scale: "-1 1", rotate: "90deg" })
	})

	it("gives a frame a border on every side and a shadow", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.click(HtmlLocator.role("button", { name: "Add shadow" }))
			yield* page.change(HtmlLocator.label("Shadow 1 y"), "8")
			yield* page.change(HtmlLocator.label("Shadow 1 blur"), "24")
			yield* page.change(HtmlLocator.label("Shadow 1 color"), "rgba(0, 0, 0, 0.2)")
			yield* page.expect(HtmlLocator.label("Shadow 1 color")).toHaveValue("rgba(0, 0, 0, 0.2)")
			yield* page.click(HtmlLocator.role("button", { name: "Add border" }))
			yield* page.change(
				Locator.inside(
					HtmlLocator.role("region", { name: "Border" }),
					HtmlLocator.label("Border width"),
				),
				"2px",
			)
			yield* page
				.expect(
					Locator.inside(
						HtmlLocator.role("region", { name: "Border" }),
						HtmlLocator.label("Border width"),
					),
				)
				.toHaveValue("2")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const card = read(board).find((each) => each.id === "card")?.styles ?? {}
		assert.strictEqual(card["box-shadow"], "0 8px 24px 0 rgba(0, 0, 0, 0.2)")
		assert.deepStrictEqual(
			["top", "right", "bottom", "left"].map((side) => card[`border-${side}-width`]),
			["2px", "2px", "2px", "2px"],
		)
	})

	// SEEN in the bug bash: with nothing picked the picture tool was off, while every other tool
	// works on empty canvas. It takes a picture with nothing picked; stored, it is put in view in a
	// frame of its own (a stored file needs the server, so that part is seen on a stage)
	it("takes a picture with nothing picked", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(HtmlLocator.label("Add a picture")).toBeDisabled(false)
			yield* page.change(HtmlLocator.label("Add a picture"), {
				files: [new globalThis.File(["png"], "team.png", { type: "image/png" })],
			})
			yield* TestHost.settle
			// it went to be stored: not turned away for want of a frame
			yield* page.expect(Locator.text("Select a frame to put the picture in.")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("draws an image layer from the design's own file, and offers to add a picture", async () => {
		const { board, layer } = seeded()
		board.files.begin(
			{ id: "pic", name: "pic.png", kind: "image/png", size: 100, digest: "a".repeat(64) },
			"blob-pic",
			person(BEA, 10),
		)
		board.files.attach("pic", "doc", "f", person(BEA, 11), "a1")
		board.designs.edit(
			"f",
			0,
			[
				{
					id: "o9",
					_tag: "AddLayer",
					layer: "photo",
					kind: "image",
					home: { parent: "card" },
					place: "p",
					name: "Team photo",
					content: "/api/files/pic",
				},
			],
			person(BEA, 12),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page
				.expect(HtmlLocator.role("img", { name: "Team photo" }))
				.toHaveAttribute("src", "/api/files/pic")
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.expect(HtmlLocator.label("Add a picture")).toExist()
			// a picture fits its box as asked
			yield* page.click(HtmlLocator.role("button", { name: "Team photo" }))
			yield* page.expect(HtmlLocator.label("Name")).toHaveValue("Team photo")
			yield* page.change(HtmlLocator.label("Fit"), "contain")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(
			read(board).find((each) => each.id === "photo")?.styles["object-fit"],
			"contain",
		)
	})

	it("lists the canvas's versions and brings an earlier one back", async () => {
		const { board, layer } = seeded()
		board.designs.edit(
			"f",
			0,
			[{ id: "o5", _tag: "SetLayer", layer: "title", slot: "content", value: "Second words" }],
			person(BEA, 6),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(Locator.text("Second words")).toExist()
			// out of the layers' way: behind a button that counts them
			const versions = HtmlLocator.role("dialog", { name: "Versions" })
			yield* page.expect(versions).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Versions 2" }))
			yield* page.expect(Locator.inside(versions, Locator.text("Shown"))).toExist()
			yield* page.click(
				Locator.inside(
					versions,
					HtmlLocator.role("button", { name: /^Bring back the version of / }),
				),
			)
			yield* page.expect(Locator.text("Hello there")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(read(board).find((each) => each.id === "title")?.content, "Hello there")
	})

	it("lists every version kept, down to the first", async () => {
		const { board, layer } = seeded()
		for (let n = 1; n <= 30; n++) {
			board.designs.edit(
				"f",
				0,
				[{ id: `v${n}`, _tag: "SetLayer", layer: "title", slot: "content", value: `Words ${n}` }],
				person(BEA, 6 + n),
			)
		}
		const kept = board.designs.history("f").length
		assert.isAbove(kept, 30)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			const earlier = HtmlLocator.role("button", { name: /^Bring back the version of / })
			yield* page.click(HtmlLocator.role("button", { name: `Versions ${kept}` }))
			yield* page.expect(earlier).toHaveCount(kept - 1)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// what was made after the version brought back leaves the canvas: the page says so
	it("says an earlier version is shown, to the one who did not bring it back too", async () => {
		const { board, layer, nudge } = seeded()
		board.designs.edit(
			"f",
			0,
			[{ id: "o5", _tag: "SetLayer", layer: "title", slot: "content", value: "Second words" }],
			person(BEA, 6),
		)
		const said = Locator.text("An earlier version is shown", { exact: false })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(Locator.text("Second words")).toExist()
			yield* page.expect(said).toBeAbsent()
			// someone else brings the first version back; the workspace nudges this page
			const first = board.designs.history("f").at(-1)?.mark ?? -1
			board.designs.restore("f", first, person(BEA, 7), "k-restore")
			yield* nudge("f")
			yield* TestHost.settle
			yield* page.expect(Locator.text("Hello there")).toExist()
			yield* page.expect(said).toExist()
			// the next change is the newest version, and shown: nothing more to say
			board.designs.edit(
				"f",
				0,
				[{ id: "o6", _tag: "SetLayer", layer: "title", slot: "content", value: "Third words" }],
				person(BEA, 8),
			)
			yield* nudge("f")
			yield* TestHost.settle
			yield* page.expect(Locator.text("Third words")).toExist()
			yield* page.expect(said).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// an Undo puts the canvas back a step: it says nothing, as Redo is the way back
	it("says nothing of an earlier version when an Undo put it back", async () => {
		const { board, layer, nudge } = seeded()
		board.designs.edit(
			"f",
			0,
			[{ id: "o5", _tag: "SetLayer", layer: "title", slot: "content", value: "Second words" }],
			person(BEA, 6),
		)
		const said = Locator.text("An earlier version is shown", { exact: false })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(Locator.text("Second words")).toExist()
			const line = board.history("doc", "f").findLast((each) => each.field === "canvas")
			board.undo(line?.seq ?? 0, person(BEA, 7), "k-undo")
			yield* nudge("f")
			yield* TestHost.settle
			yield* page.expect(Locator.text("Hello there")).toExist()
			yield* page.expect(said).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// ⌘Z takes back the person's own change, ⌘⇧Z puts it back, and ⌘Z takes the redo back again
	// the canvas shows a step that put back all it took: no toast says it again
	it("undoes and redoes the page's own changes by its keys, quietly", async () => {
		const { board, layer } = seeded()
		const shown = () =>
			read(board)
				.filter((each) => !each.deleted)
				.map((each) => each.content)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(layerRow("Hello there"))
			yield* page.keydown(layerRow("Hello there"), "Backspace")
			yield* page.expect(layerRow("Hello there")).toBeAbsent()
			yield* page.press("z", { code: "KeyZ", meta: true })
			yield* page.expect(layerRow("Hello there")).toExist()
			// no toast: a screen reader hears it from the page's status instead
			const status = HtmlLocator.role("status")
			yield* page.expect(Locator.inside(status, Locator.text("Undone"))).toExist()
			yield* page.expect(Locator.text("Undone")).toHaveCount(1)
			assert.include(shown(), "Hello there")
			yield* page.press("z", { code: "KeyZ", meta: true, shift: true })
			yield* page.expect(layerRow("Hello there")).toBeAbsent()
			yield* page.expect(Locator.inside(status, Locator.text("Redone"))).toExist()
			yield* page.expect(Locator.text("Redone")).toHaveCount(1)
			assert.notInclude(shown(), "Hello there")
			// the redo is taken back by its line, not walked past
			yield* page.press("z", { code: "KeyZ", meta: true })
			yield* page.expect(layerRow("Hello there")).toExist()
			assert.include(shown(), "Hello there")
			// a change of the page's own leaves nothing to redo
			yield* page.click(layerRow("Card"))
			yield* page.keydown(layerRow("Card"), "d", { code: "KeyD", meta: true })
			yield* page.press("z", { code: "KeyZ", meta: true, shift: true })
			yield* page.expect(Locator.text("Nothing to redo")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// one rule for both keys: in a field they are the field's own, anywhere else the page's
	it("answers ⌘Z and ⌘⇧Z outside a field only", async () => {
		const { board, layer } = seeded()
		const words = () => read(board).find((each) => each.id === "title")?.content
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(layerRow("Hello there"))
			yield* page.change(HtmlLocator.label("Words"), "Goodbye")
			for (const shift of [false, true]) {
				yield* page.focus(HtmlLocator.label("Words"))
				yield* page.press("z", { code: "KeyZ", meta: true, shift })
				yield* page.expectIgnored()
				assert.strictEqual(words(), "Goodbye", `shift: ${shift}`)
			}
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN: with a design open, ⌘Z tried to take back an automation turned on in another tab, while
	// nothing on the canvas moved
	it("undoes the design's own change, not a later one made elsewhere", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(layerRow("Hello there"))
			yield* page.keydown(layerRow("Hello there"), "Backspace")
			yield* page.expect(layerRow("Hello there")).toBeAbsent()
			// on another page, after it
			const now = yield* Clock.currentTimeMillis
			board.docs.edit("d", "title", "Launch plan", "Launch notes", person(BEA, now), "k-title")
			yield* page.press("z", { code: "KeyZ", meta: true })
			yield* page.expect(layerRow("Hello there")).toExist()
			// nothing of theirs is left here: it says so, and the other change stays
			yield* page.press("z", { code: "KeyZ", meta: true })
			yield* page.expect(Locator.text("Nothing of yours to undo here.")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(board.docs.get("d")?.title, "Launch notes")
	})

	// someone else changed the same layer since: the redo says what it could not put back
	it("says so when a redo cannot be done, as someone changed the same since", async () => {
		const { board, layer, nudge } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(layerRow("Hello there"))
			yield* page.keydown(layerRow("Hello there"), "Backspace")
			yield* page.expect(layerRow("Hello there")).toBeAbsent()
			yield* page.press("z", { code: "KeyZ", meta: true })
			yield* page.expect(layerRow("Hello there")).toExist()
			board.designs.edit(
				"f",
				0,
				[{ id: "o9", _tag: "SetLayer", layer: "title", slot: "content", value: "Bea's words" }],
				person("ann@example.com", 50),
			)
			yield* nudge("f")
			yield* TestHost.settle
			yield* page.press("z", { code: "KeyZ", meta: true, shift: true })
			yield* page.expect(Locator.text("Couldn't redo")).toExist()
			// the layer stands with the other's words
			yield* page.expect(layerRow("Bea's words")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// a redo that would change only what someone has taken away since changes nothing seen:
	// it is refused, never said to be done
	it("refuses a redo whose layer someone took away since", async () => {
		const { board, layer, nudge } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(layerRow("Hello there"))
			yield* page.change(HtmlLocator.label("Words"), "Goodbye")
			yield* page.click(layerRow("Card"))
			yield* page.press("z", { code: "KeyZ", meta: true })
			yield* page.expect(layerRow("Hello there")).toExist()
			board.designs.edit(
				"f",
				0,
				[{ id: "o9", _tag: "SetLayer", layer: "title", slot: "deleted", value: "1" }],
				person("ann@example.com", 50),
			)
			yield* nudge("f")
			yield* TestHost.settle
			yield* page.press("z", { code: "KeyZ", meta: true, shift: true })
			yield* page.expect(Locator.text("Couldn't redo")).toExist()
			yield* page.expect(Locator.text("Redone")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("knows an earlier version from the newest", () => {
		assert.strictEqual(earlierShown([]), false)
		assert.strictEqual(
			earlierShown([
				{ mark: 3, shown: true },
				{ mark: 1, shown: false },
			]),
			false,
		)
		assert.strictEqual(
			earlierShown([
				{ mark: 3, shown: false },
				{ mark: 1, shown: true },
			]),
			true,
		)
		assert.strictEqual(
			earlierShown([
				{ mark: 3, shown: false },
				{ mark: 1, shown: true, undid: true },
			]),
			false,
		)
	})

	it("lists what a bot changed, in words, undoes it, and clears the list once marked seen", async () => {
		const { board, layer } = seeded()
		const bot = `agent_${"c".repeat(32)}`
		board.bots.connect(bot, "Claude", person(BEA, 5))
		board.designs.change(
			"f",
			[{ id: "o5", _tag: "SetLayer", layer: "title", slot: "content", value: "Bot words" }],
			actorOf(BEA, bot, "mcp", 6),
			"k-bot",
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			const edits = HtmlLocator.role("region", { name: "Changed by bots" })
			yield* page.expect(Locator.inside(edits, Locator.text("A text reworded"))).toExist()
			yield* page
				.expect(Locator.inside(edits, Locator.text("Claude for Bea", { exact: false })))
				.toExist()
			yield* page.click(
				Locator.inside(edits, HtmlLocator.role("button", { name: /^Undo A text reworded, / })),
			)
			yield* page.expect(Locator.inside(edits, Locator.text("Undone"))).toExist()
			// Versions names the bot by its app, not its id
			const versions = HtmlLocator.role("dialog", { name: "Versions" })
			yield* page.click(HtmlLocator.role("button", { name: /^Versions \d+$/ }))
			yield* page.expect(Locator.inside(versions, Locator.text("Claude"))).toExist()
			yield* page.expect(Locator.text("Hello there")).toExist()
			yield* page.click(Locator.inside(edits, HtmlLocator.role("button", { name: "Mark seen" })))
			yield* page.expect(edits).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(read(board).find((each) => each.id === "title")?.content, "Hello there")
	})

	it("draws a drawing as a picture of its markup, never as markup in the page", async () => {
		const { board, layer } = seeded()
		const markup = '<svg viewBox="0 0 10 10"><script>alert(1)</script><circle r="4"/></svg>'
		board.designs.edit(
			"f",
			0,
			[
				{
					id: "o8",
					_tag: "AddLayer",
					layer: "mark",
					kind: "vector",
					home: { parent: "card" },
					place: "p",
					name: "Logo",
					content: markup,
				},
			],
			person(BEA, 12),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page
				.expect(HtmlLocator.role("img", { name: "Logo" }))
				.toHaveAttribute("src", drawingSrc(markup))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.match(drawingSrc(markup), /^data:image\/svg\+xml;charset=utf-8,%3Csvg%20xmlns%3D/u)
	})

	it("sets a drawing's stroke, its width and its fill on its svg", async () => {
		const { board, layer } = seeded()
		board.designs.edit(
			"f",
			0,
			[
				{
					id: "o9",
					_tag: "AddLayer",
					layer: "mark",
					kind: "vector",
					home: { parent: "card" },
					place: "p",
					name: "Path",
					content:
						'<svg viewBox="0 0 10 10" fill="none" stroke="#18181b"><path d="M0 0h10"/></svg>',
				},
			],
			person(BEA, 12),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Path" }))
			yield* page.expect(HtmlLocator.label("Stroke")).toHaveValue("#18181b")
			yield* page.change(HtmlLocator.label("Stroke"), "#2563eb")
			yield* page.change(HtmlLocator.label("Stroke width"), "4")
			// a drawing's own fill is the one named Fill; the layer's behind it is its Background
			yield* page.expect(HtmlLocator.role("region", { name: "Background" })).toExist()
			yield* page.change(HtmlLocator.label("Fill", { exact: true }), "#fde68a")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(
			read(board).find((each) => each.id === "mark")?.content,
			// the wider stroke gets room: half its change on every side
			'<svg viewBox="-1 -1 12 12" stroke="#2563eb" stroke-width="4" fill="#fde68a"><path d="M0 0h10"/></svg>',
		)
	})

	// One use of the canvas at a time: each pair a person can reach, the second started while the
	// first is going.
	it("closes a drawing's points when the pen is taken up, and when the page is presented", async () => {
		const { board, layer } = seeded()
		board.designs.edit(
			"f",
			0,
			[
				{
					id: "o9",
					_tag: "AddLayer",
					layer: "mark",
					kind: "vector",
					home: { parent: "card" },
					place: "p",
					name: "Path",
					content:
						'<svg viewBox="0 0 20 20" fill="none" stroke="#18181b"><path d="M2 2 L18 2 L18 18"/></svg>',
				},
			],
			person(BEA, 12),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			const points = HtmlLocator.role("application", { name: "Points" })
			const pen = HtmlLocator.role("button", { name: "Pen" })
			const open = Effect.gen(function* () {
				yield* page.click(HtmlLocator.role("button", { name: "Path" }))
				yield* page.mounted(Track, {
					_tag: "Measured",
					box: { x: 100, y: 100, width: 20, height: 20 },
					lie: { width: 20, height: 20, turn: 0 },
				})
				yield* page.mounted(Track, { _tag: "PressedStageKey", ...ENTER })
				yield* page.expect(points).toExist()
			})
			// points, then the pen: the points close and the pen is up
			yield* open
			yield* page.click(pen)
			yield* page.expect(points).toBeAbsent()
			yield* page.expect(pen).toHaveAttribute("aria-pressed", "true")
			// the pen, then points: the pen is put away
			yield* page.click(pen)
			yield* open
			yield* page.expect(pen).toHaveAttribute("aria-pressed", "false")
			// points, then presenting: the points close
			yield* page.click(HtmlLocator.role("button", { name: "Present" }))
			yield* page.expect(points).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("keeps the path the pen has drawn when the page is presented", async () => {
		const { board, layer } = seeded()
		const vectors = () => read(board).filter((each) => each.kind === "vector" && !each.deleted)
		assert.strictEqual(vectors().length, 0)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			const pen = HtmlLocator.role("button", { name: "Pen" })
			yield* page.click(pen)
			const frame = { id: "card", left: 0, top: 0, borderLeft: 0, borderTop: 0 }
			yield* page.mounted(PenTrack, { _tag: "PenPressed", x: 10, y: 10, frame })
			yield* page.mounted(PenTrack, { _tag: "PenReleased" })
			yield* page.mounted(PenTrack, { _tag: "PenPressed", x: 60, y: 40, frame })
			yield* page.mounted(PenTrack, { _tag: "PenReleased" })
			yield* page.click(HtmlLocator.role("button", { name: "Present" }))
			// the pen is put away with what it drew kept, as Enter keeps it
			yield* page.expect(layerRow("Path")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(vectors().length, 1)
	})

	// SEEN in a browser: a path drawn in a frame took two presses of undo, one of which changed
	// nothing to see. The path and the frame's becoming its origin went as two edits.
	it("keeps a path drawn in a frame as one change: one undo takes all of it back", async () => {
		const { board, layer } = seeded()
		const lines = () => board.history("doc", "f").filter((each) => each.field === "canvas").length
		const card = () => read(board).find((each) => each.id === "card")?.styles["position"]
		const vectors = () => read(board).filter((each) => each.kind === "vector" && !each.deleted)
		const before = lines()
		assert.isUndefined(card())
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Pen" }))
			const frame = { id: "card", left: 0, top: 0, borderLeft: 0, borderTop: 0 }
			yield* page.mounted(PenTrack, { _tag: "PenPressed", x: 10, y: 10, frame })
			yield* page.mounted(PenTrack, { _tag: "PenReleased" })
			yield* page.mounted(PenTrack, { _tag: "PenPressed", x: 60, y: 40, frame })
			yield* page.mounted(PenTrack, { _tag: "PenReleased" })
			yield* page.mounted(PenTrack, { _tag: "PenKey", key: "Enter" })
			// what is drawn is selected, as anything added is
			yield* page.expect(HtmlLocator.label("Name")).toHaveValue("Path")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(vectors().length, 1)
		assert.strictEqual(vectors()[0]?.parent, "card")
		assert.strictEqual(card(), "relative")
		assert.strictEqual(lines(), before + 1)
	})

	// SEEN in a browser: a text was undone, a path was drawn where no frame is, and ⌘⇧Z then
	// brought the text back. A change of the page's own leaves nothing to redo; this one did not.
	it("leaves nothing to redo after a path is drawn where no frame is", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(layerRow("Hello there"))
			yield* page.change(HtmlLocator.label("Words"), "Goodbye")
			yield* page.click(layerRow("Card"))
			yield* page.press("z", { code: "KeyZ", meta: true })
			yield* page.click(HtmlLocator.role("button", { name: "Pen" }))
			yield* page.mounted(PenTrack, { _tag: "PenPressed", x: 500, y: 300, frame: null })
			yield* page.mounted(PenTrack, { _tag: "PenReleased" })
			yield* page.mounted(PenTrack, { _tag: "PenPressed", x: 560, y: 340, frame: null })
			yield* page.mounted(PenTrack, { _tag: "PenReleased" })
			yield* page.mounted(PenTrack, { _tag: "PenKey", key: "Enter" })
			yield* page.press("z", { code: "KeyZ", meta: true, shift: true })
			yield* page.expect(Locator.text("Nothing to redo")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// as a text or a rectangle does: on empty canvas, what the pen draws comes in a frame of its own
	it("keeps a path drawn where no frame is, in a frame of its own around it", async () => {
		const { board, layer } = seeded()
		const live = () => read(board).filter((each) => !each.deleted)
		const had = new Set(live().map((each) => each.id))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Pen" }))
			yield* page.expect(Locator.text("Click to start a path", { exact: false })).toExist()
			yield* page.mounted(PenTrack, { _tag: "PenPressed", x: 500, y: 300, frame: null })
			yield* page.mounted(PenTrack, { _tag: "PenReleased" })
			yield* page.expect(Locator.text("Start a path inside a frame.")).toBeAbsent()
			// a frame under a later point does not take the path: it began on its own
			const card = { id: "card", left: 0, top: 0, borderLeft: 0, borderTop: 0 }
			yield* page.mounted(PenTrack, { _tag: "PenPressed", x: 560, y: 340, frame: card })
			yield* page.mounted(PenTrack, { _tag: "PenReleased" })
			yield* page.mounted(PenTrack, { _tag: "PenKey", key: "Enter" })
			yield* page.expect(HtmlLocator.role("button", { name: "Path" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const made = live().filter((each) => !had.has(each.id))
		const path = made.find((each) => each.kind === "vector")
		const frame = made.find((each) => each.kind === "frame")
		assert.isDefined(path)
		assert.isDefined(frame)
		assert.strictEqual(path?.parent, frame?.id)
		assert.isNull(frame?.parent ?? null)
	})

	it("puts a point on a drawing's path and takes it away, leaving the drawing", async () => {
		const { board, layer } = seeded()
		board.designs.edit(
			"f",
			0,
			[
				{
					id: "o9",
					_tag: "AddLayer",
					layer: "mark",
					kind: "vector",
					home: { parent: "card" },
					place: "p",
					name: "Path",
					content:
						'<svg viewBox="0 0 20 20" fill="none" stroke="#18181b"><path d="M2 2 L18 2 L18 18"/></svg>',
				},
			],
			person(BEA, 12),
		)
		const drawn = () => read(board).find((each) => each.id === "mark")?.content
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			const canvas = HtmlLocator.role("application", { name: "Canvas" })
			yield* page.click(HtmlLocator.role("button", { name: "Path" }))
			yield* page.mounted(Track, {
				_tag: "Measured",
				box: { x: 100, y: 100, width: 20, height: 20 },
				lie: { width: 20, height: 20, turn: 0 },
			})
			yield* page.mounted(Track, { _tag: "PressedStageKey", ...ENTER })
			const points = HtmlLocator.role("application", { name: "Points" })
			yield* page.expect(points).toExist()
			// a press on its first stretch, half way along: a point there, written when let go
			yield* page.mounted(PointTrack, { _tag: "PointAdded", x: 110, y: 103 })
			yield* page.mounted(PointTrack, { _tag: "PointReleased" })
			assert.strictEqual(
				drawn(),
				'<svg viewBox="0 0 20 20" fill="none" stroke="#18181b"><path d="M2 2 L10 2 L18 2 L18 18"/></svg>',
			)
			// the canvas's own Backspace stands down while the points are open: the drawing stays
			yield* page.keydown(canvas, "Backspace")
			yield* page.expect(points).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Path" })).toExist()
			// the points' Backspace takes away the point last pressed
			yield* page.mounted(PointTrack, { _tag: "PointDeleted" })
			yield* page.expect(points).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(
			drawn(),
			'<svg viewBox="0 0 20 20" fill="none" stroke="#18181b"><path d="M2 2 L18 2 L18 18"/></svg>',
		)
	})

	it("bends a drawing's path by a point's handles, and goes on with it by the pen", async () => {
		const { board, layer } = seeded()
		board.designs.edit(
			"f",
			0,
			[
				{
					id: "o9",
					_tag: "AddLayer",
					layer: "mark",
					kind: "vector",
					home: { parent: "card" },
					place: "p",
					name: "Path",
					content: '<svg viewBox="0 0 40 20"><path d="M2 10 L20 10 L38 10"/></svg>',
				},
			],
			person(BEA, 12),
		)
		const d = () =>
			/ d="([^"]*)"/u.exec(read(board).find((each) => each.id === "mark")?.content ?? "")?.[1]
		const lies = {
			box: { x: 100, y: 100, width: 40, height: 20 },
			lie: { width: 40, height: 20, turn: 0 },
		}
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Path" }))
			yield* page.mounted(Track, { _tag: "Measured", ...lies })
			yield* page.mounted(Track, { _tag: "PressedStageKey", ...ENTER })
			// the corner in the middle made smooth, then one side of it pulled down alone
			yield* page.mounted(PointTrack, { _tag: "PointTurned", index: 1 })
			assert.strictEqual(d(), "M2 2 C2 2 14 2 20 2 C26 2 38 2 38 2")
			yield* page.mounted(PointTrack, { _tag: "HandlePressed", side: "out" })
			yield* page.mounted(PointTrack, { _tag: "PointDragged", dx: 0, dy: 6, alt: true })
			yield* page.mounted(PointTrack, { _tag: "PointReleased" })
			assert.include(d() ?? "", "C2 2 14 2 20 2 C26 ")
			yield* page.mounted(PointTrack, { _tag: "PointsDone" })
			// the pen on its last point goes on from there, in the same drawing
			const before = read(board).length
			const end = { x: 138, y: 102 }
			yield* page.click(HtmlLocator.role("button", { name: "Pen" }))
			yield* page.mounted(PenTrack, {
				_tag: "PenPressed",
				...end,
				frame: null,
				drawings: [{ layer: "mark", ...lies }],
			})
			yield* page.mounted(PenTrack, { _tag: "PenReleased" })
			yield* page.mounted(PenTrack, { _tag: "PenPressed", x: 138, y: 150, frame: null })
			yield* page.mounted(PenTrack, { _tag: "PenReleased" })
			yield* page.mounted(PenTrack, { _tag: "PenKey", key: "Enter" })
			assert.lengthOf(read(board), before)
			assert.match(d() ?? "", / L38 \d+$/u)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN in a browser: Enter kept a path, and the next Enter and Backspace did nothing to it. The
	// pen's sheet had the caret, and went; the caret was left on the page.
	it("gives the canvas the caret back once the pen keeps a path", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			const canvas = HtmlLocator.role("application", { name: "Canvas" })
			yield* page.click(HtmlLocator.role("button", { name: "Pen" }))
			const frame = { id: "card", left: 0, top: 0, borderLeft: 0, borderTop: 0 }
			for (const [x, y] of [
				[10, 10],
				[60, 40],
				[20, 70],
			] as const) {
				yield* page.mounted(PenTrack, { _tag: "PenPressed", x, y, frame })
				yield* page.mounted(PenTrack, { _tag: "PenReleased" })
			}
			yield* page.mounted(PenTrack, { _tag: "PenKey", key: "Enter" })
			yield* page.expect(HtmlLocator.label("Name")).toHaveValue("Path")
			yield* page.expect(canvas).toBeFocused()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN in a browser: Escape closed a path's points, and Backspace then did nothing. The points'
	// sheet had the caret, and went; the caret was left on the page.
	it("gives the canvas the caret back once a path's points close", async () => {
		const { board, layer } = seeded()
		board.designs.edit(
			"f",
			0,
			[
				{
					id: "o9",
					_tag: "AddLayer",
					layer: "mark",
					kind: "vector",
					home: { parent: "card" },
					place: "p",
					name: "Path",
					content:
						'<svg viewBox="0 0 20 20" fill="none" stroke="#18181b"><path d="M2 2 L18 2 L18 18"/></svg>',
				},
			],
			person(BEA, 12),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			const canvas = HtmlLocator.role("application", { name: "Canvas" })
			const points = HtmlLocator.role("application", { name: "Points" })
			yield* page.click(HtmlLocator.role("button", { name: "Path" }))
			yield* page.mounted(Track, {
				_tag: "Measured",
				box: { x: 100, y: 100, width: 20, height: 20 },
				lie: { width: 20, height: 20, turn: 0 },
			})
			yield* page.mounted(Track, { _tag: "PressedStageKey", ...ENTER })
			yield* page.expect(points).toExist()
			yield* page.mounted(PointTrack, { _tag: "PointsDone" })
			yield* page.expect(points).toBeAbsent()
			yield* page.expect(canvas).toBeFocused()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("moves a layer into another frame, and renames the page with nothing selected", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.change(HtmlLocator.label("Page name"), "Sign in")
			yield* page.expect(HtmlLocator.role("button", { name: "Sign in" })).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Add frame" }))
			yield* page.click(HtmlLocator.role("button", { name: "Add frame" }))
			yield* page.expect(HtmlLocator.role("button", { name: "Frame 2" })).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
			yield* page.change(HtmlLocator.label("Inside"), frameNamed(board, "Frame 2"))
			yield* page.expect(HtmlLocator.label("Inside")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(
			read(board).find((each) => each.id === "title")?.parent,
			frameNamed(board, "Frame 2"),
		)
		// a new screen keeps what is put in it off its edges, and apart: the room a frame starts with
		const screen = read(board).find((each) => each.id === frameNamed(board, "Frame 2"))?.styles
		assert.deepStrictEqual(
			["padding-top", "padding-right", "padding-bottom", "padding-left", "row-gap"].map(
				(prop) => screen?.[prop],
			),
			["16px", "16px", "16px", "16px", "8px"],
		)
	})

	it("colors the page behind its layers from the Page section, and takes the color off again", async () => {
		const { board, layer } = seeded()
		const canvas = HtmlLocator.role("application", { name: "Canvas" })
		const background = () => board.designs.canvas("f").pages.get(FIRST_PAGE)?.background
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(canvas).toHaveAttribute("data-background", "")
			yield* page.change(HtmlLocator.label("Page background"), "#112233")
			// the stage is drawn with it, and the page keeps it
			yield* page.expect(canvas).toHaveAttribute("data-background", "#112233")
			assert.strictEqual(background(), "#112233")
			yield* page.change(HtmlLocator.label("Page background"), "")
			yield* page.expect(canvas).toHaveAttribute("data-background", "")
			assert.isUndefined(background())
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("shows who else has the design open", async () => {
		const { layer, here } = seeded()
		const also = HtmlLocator.role("group", { name: "Also here" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(Locator.text("Hello there")).toExist()
			yield* page.expect(also).toBeAbsent()
			yield* here("f", ["ada@example.com", BEA])
			yield* TestHost.settle
			yield* page.expect(Locator.inside(also, HtmlLocator.role("img"))).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("holds the zoom's menu and who else is here at the top of the right panel", async () => {
		const { layer, here } = seeded()
		const top = HtmlLocator.role("group", { name: "View" })
		const level = (label: string) =>
			Locator.inside(top, HtmlLocator.role("button", { name: label }))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(Locator.text("Hello there")).toExist()
			yield* page.expect(Locator.inside(top, HtmlLocator.role("img"))).toBeAbsent()
			yield* here("f", ["ada@example.com", BEA])
			yield* TestHost.settle
			yield* page.expect(Locator.inside(top, HtmlLocator.role("img"))).toExist()
			// its menu zooms, as the one at the canvas's corner does
			yield* page.click(level("100%"))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Zoom in" }))
			yield* page.expect(level("150%")).toExist()
			// and holds the choices of how a press picks and snaps
			yield* page.click(level("150%"))
			yield* page
				.expect(HtmlLocator.role("menuitemcheckbox", { name: "Snap to whole pixels" }))
				.toExist()
			yield* page
				.expect(HtmlLocator.role("menuitemcheckbox", { name: "Click picks the deepest layer" }))
				.toExist()
			// and of what is drawn over the canvas: each is shown until it is picked away
			for (const name of ["Layout guides", "Other people's pointers", "Comments on the canvas"]) {
				const choice = HtmlLocator.role("menuitemcheckbox", { name })
				yield* page.expect(choice).toHaveAttribute("aria-checked", "true")
				yield* page.click(choice)
				yield* page.expect(choice).toHaveAttribute("aria-checked", "false")
			}
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("shows a bot at work on its frame and beside the people, until it is done or quiet", async () => {
		const { layer, work } = seeded()
		const bot = { here: "f", bot: "agent_1", name: "Claude", mark: "blob-orange" }
		const onFrame = HtmlLocator.role("img", { name: "Claude is working here" })
		const beside = HtmlLocator.role("img", { name: "Claude, working" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(Locator.text("Hello there")).toExist()
			yield* page.expect(onFrame).toBeAbsent()
			// it changed a layer in the frame: the frame's label and the header say so
			yield* work({ ...bot, layers: ["title"], done: false })
			yield* TestHost.settle
			yield* page.expect(onFrame).toExist()
			yield* page.expect(beside).toExist()
			yield* work({ ...bot, layers: [], done: true })
			yield* TestHost.settle
			yield* page.expect(onFrame).toBeAbsent()
			yield* page.expect(beside).toBeAbsent()
			// one that never says it is done is gone once it has been quiet a while
			yield* work({ ...bot, layers: ["title"], done: false })
			yield* TestHost.settle
			yield* TestClock.adjust("20 seconds")
			yield* work({ ...bot, layers: ["card"], done: false })
			yield* TestHost.settle
			yield* TestClock.adjust("20 seconds")
			yield* TestHost.settle
			yield* page.expect(onFrame).toExist()
			yield* TestClock.adjust("10 seconds")
			yield* TestHost.settle
			yield* page.expect(onFrame).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	it("says how to connect an agent while nothing is picked", async () => {
		const { layer } = seeded()
		const connect = HtmlLocator.role("region", { name: "Connect your agent" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(connect).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
			yield* page.expect(connect).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("duplicates the selected layer beside it, with what is in it", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.mounted(Track, { _tag: "PressedDuplicate" })
			// what a copy or a cut puts on the clipboard: the selected layer as HTML
			yield* page
				.expect(HtmlLocator.role("application", { name: "Canvas" }))
				.toHaveAttribute("data-html", /^<div[^>]*>\n {2}<div[^>]*>Hello there<\/div>/u)
			yield* page.expect(HtmlLocator.role("button", { name: "Hello there" })).toHaveCount(2)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(topFrames(board), ["Card", "Card"])
		assert.strictEqual(read(board).filter((each) => each.content === "Hello there").length, 2)
	})

	// SEEN in a browser: a text cut and pasted straight back went nowhere. The cut left nothing
	// selected, so the paste aimed at the bare page, and the board said to "wrap it in a div".
	it("pastes a layer just cut back where it was cut from: its frame is what stays selected", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
			yield* page.mounted(Track, { _tag: "CutLayer" })
			yield* page.expect(HtmlLocator.role("button", { name: "Hello there" })).toBeAbsent()
			// the frame it was in is selected: its name is in the inspector
			yield* page.expect(HtmlLocator.label("Name")).toHaveValue("Card")
			yield* page.mounted(Track, { _tag: "Pasted", html: "<p>Hello there</p>", near: null })
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const back = read(board).find((each) => each.content === "Hello there")
		assert.strictEqual(back?.parent, "card")
	})

	// SEEN in a browser: words pasted with nothing selected aimed at the bare page, which takes only
	// frames, and the page said to "wrap it in a div". They go into the frame in view instead.
	it("pastes into the frame in view when nothing is selected", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(Locator.text("Hello there")).toExist()
			yield* page.mounted(Track, { _tag: "Pasted", html: "<p>Pasted words</p>", near: "card" })
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(read(board).find((each) => each.content === "Pasted words")?.parent, "card")
	})

	// The board's own refusal there is written for a bot ("wrap it in a div"). A person is told what
	// to do, and nothing is sent to be refused.
	it("says to add a frame first when words are pasted with no frame to take them", async () => {
		const { board, layer } = seeded()
		const before = read(board).length
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(Locator.text("Hello there")).toExist()
			yield* page.mounted(Track, { _tag: "Pasted", html: "<p>Loose words</p>", near: null })
			yield* page.expect(Locator.text("Add a frame first, then paste into it.")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(read(board).length, before)
	})

	// SEEN in a browser: a frame's side dragged in, then ⌘Z. The page said "Undone" and went on
	// drawing the dragged size: the drag's size is drawn while the layer holds what it held
	// before, and an undo is exactly what makes it hold that again.
	it("draws a resize undone as the board has it, not as it was dragged", async () => {
		const { board, layer } = seeded()
		const width = Locator.inside(
			HtmlLocator.role("region", { name: "Layout" }),
			HtmlLocator.label("Width"),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.mounted(Track, {
				_tag: "Measured",
				box: { x: 10, y: 10, width: 200, height: 100 },
				lie: { width: 200, height: 100, turn: 0 },
			})
			for (const phase of ["start", "move", "end"] as const) {
				yield* page.mounted(Track, { _tag: "DraggedHandle", edge: "right", phase, dx: 60, dy: 0 })
			}
			yield* TestHost.settle
			yield* page.expect(width).toHaveValue("260")
			yield* page.press("z", { code: "KeyZ", meta: true })
			yield* page.expect(width).toHaveValue("")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.isUndefined(read(board).find((each) => each.id === "card")?.styles["width"])
	})

	it("fits a layer by its handle pressed twice, fills with alt, and sizes it by the keys", async () => {
		const { board, layer } = seeded()
		const held = (prop: string) => read(board).find((each) => each.id === "card")?.styles[prop]
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.mounted(Track, {
				_tag: "Measured",
				box: { x: 10, y: 10, width: 200, height: 100 },
				lie: { width: 200, height: 100, turn: 0 },
			})
			yield* page.expect(Locator.text("200 × 100")).toExist()
			const canvas = HtmlLocator.role("application", { name: "Canvas" })
			yield* page.keydown(canvas, "ArrowRight", { code: "ArrowRight", meta: true, shift: true })
			assert.strictEqual(held("width"), "208px")
			yield* page.mounted(Track, { _tag: "FittedHandle", edge: "bottom-right", fill: false })
			assert.deepStrictEqual([held("width"), held("height")], ["fit-content", "fit-content"])
			yield* page.mounted(Track, { _tag: "FittedHandle", edge: "left", fill: true })
			assert.deepStrictEqual([held("width"), held("height")], ["100%", "fit-content"])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// The same by the field: a Height typed under the layer's least height changed nothing drawn.
	it("types a size past the layer's own least size: the least size goes with it", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.click(HtmlLocator.role("button", { name: "Min and max sizes" }))
			yield* page.change(HtmlLocator.label("Min height"), "300")
			yield* page.change(
				Locator.inside(HtmlLocator.role("region", { name: "Layout" }), HtmlLocator.label("Height")),
				"200",
			)
			yield* TestHost.settle
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const card = read(board).find((each) => each.id === "card")?.styles
		assert.strictEqual(card?.["height"], "200px")
		assert.strictEqual(card?.["min-height"], "200px")
	})

	it("drags a side past the layer's own least size: the least size goes with it", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.click(HtmlLocator.role("button", { name: "Min and max sizes" }))
			yield* page.change(HtmlLocator.label("Min height"), "300")
			yield* page.mounted(Track, {
				_tag: "Measured",
				box: { x: 10, y: 10, width: 200, height: 300 },
				lie: { width: 200, height: 300, turn: 0 },
			})
			for (const phase of ["start", "move", "end"] as const) {
				yield* page.mounted(Track, {
					_tag: "DraggedHandle",
					edge: "bottom",
					phase,
					dx: 0,
					dy: -100,
				})
			}
			yield* TestHost.settle
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const card = read(board).find((each) => each.id === "card")?.styles
		assert.strictEqual(card?.["height"], "200px")
		assert.strictEqual(card?.["min-height"], "200px")
	})

	it("shows where someone else points on the canvas, until they leave", async () => {
		const { layer, here, points } = seeded()
		const pointer = HtmlLocator.role("img", { name: "ada@example.com's pointer" })
		const at = (place: unknown) => points("f", { from: "ada@example.com", tab: 1, at: place })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(Locator.text("Hello there")).toExist()
			yield* here("f", ["ada@example.com", BEA])
			yield* at({ page: FIRST_PAGE, x: 40, y: 30, layer: "card" })
			yield* TestHost.settle
			yield* page.expect(pointer).toExist()
			// a value that is not a canvas's point is no pointer
			yield* at({ anchor: 3 })
			yield* TestHost.settle
			yield* page.expect(pointer).toBeAbsent()
			yield* at({ page: FIRST_PAGE, x: 40, y: 30, layer: null })
			yield* TestHost.settle
			yield* page.expect(pointer).toExist()
			yield* here("f", [BEA])
			yield* TestHost.settle
			yield* page.expect(pointer).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("draws a layer as someone else drags it, and as it is once they let go", async () => {
		const { board, layer, here, points } = seeded()
		const width = Locator.inside(
			HtmlLocator.role("region", { name: "Layout" }),
			HtmlLocator.label("Width"),
		)
		const at = (gesture: unknown) =>
			points("f", {
				from: "ada@example.com",
				tab: 1,
				at: { page: FIRST_PAGE, x: null, y: null, layer: "card", gesture },
			})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* here("f", ["ada@example.com", BEA])
			yield* at({ layer: "card", styles: { width: "321px" } })
			yield* TestHost.settle
			yield* page.expect(width).toHaveValue("321")
			// let go without keeping it: the card is as it was
			yield* at(null)
			yield* TestHost.settle
			yield* page.expect(width).toHaveValue("")
			// a page that leaves mid-drag leaves nothing drawn behind
			yield* at({ layer: "card", styles: { width: "400px" } })
			yield* TestHost.settle
			yield* page.expect(width).toHaveValue("400")
			yield* here("f", [BEA])
			yield* TestHost.settle
			yield* page.expect(width).toHaveValue("")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		// nothing of it is kept
		assert.strictEqual(read(board).find((each) => each.id === "card")?.styles["width"], undefined)
	})

	it("names a font from its file, keeping only what a family may hold", () => {
		assert.strictEqual(familyOf("Brand_Display-Bold.woff2"), "Brand Display Bold")
		assert.strictEqual(familyOf("  Inter (v4).ttf"), "Inter v4")
		assert.strictEqual(familyOf("___.otf"), "Font")
		assert.strictEqual(familyOf(`${"a".repeat(60)}.woff`).length, 40)
	})

	it("carries a font: listed, offered for a text, loaded, and let go", async () => {
		const { board, layer } = seeded()
		board.files.begin(
			{ id: "fnt", name: "Brand.woff2", kind: "font/woff2", size: 100, digest: "b".repeat(64) },
			"blob-fnt",
			person(BEA, 30),
		)
		board.files.attach("fnt", "doc", "f", person(BEA, 31), "a-fnt")
		board.designs.edit(
			"f",
			0,
			[{ id: "sf", _tag: "SetFont", family: "Brand", file: "/api/files/fnt" }],
			person(BEA, 32),
		)
		const fonts = HtmlLocator.role("region", { name: "Fonts" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("radio", { name: "Theme" }))
			yield* page.expect(Locator.inside(fonts, Locator.text("Brand"))).toExist()
			yield* page.click(HtmlLocator.role("radio", { name: "Design" }))
			yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
			yield* page.click(HtmlLocator.role("button", { name: /^Font: / }))
			yield* page.click(HtmlLocator.role("menuitem", { name: /^Brand/ }))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(
			read(board).find((each) => each.content === "Hello there")?.styles["font-family"],
			'"Brand", system-ui, sans-serif',
		)
		assert.include(
			board.designs.html("f")[0]?.html ?? "",
			'@font-face { font-family: "Brand"; src: url("/api/files/fnt"); }',
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("radio", { name: "Theme" }))
			yield* page.click(HtmlLocator.role("button", { name: "Stop carrying Brand" }))
			yield* page.expect(Locator.inside(fonts, Locator.text("Brand"))).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.notInclude(board.designs.html("f")[0]?.html ?? "", "@font-face")
	})

	it("shows a frame's picture fill, changes how it fits, and takes it off", async () => {
		const { board, layer } = seeded()
		board.files.begin(
			{ id: "pic", name: "sky.png", kind: "image/png", size: 100, digest: "c".repeat(64) },
			"blob-pic",
			person(BEA, 30),
		)
		board.files.attach("pic", "doc", "f", person(BEA, 31), "a-pic")
		const card = () => read(board).find((each) => each.id === "card")?.styles ?? {}
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.expect(HtmlLocator.label("Add image fill")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		board.designs.edit(
			"f",
			0,
			[
				{
					id: "bg",
					_tag: "SetStyle",
					layer: "card",
					prop: "background-image",
					value: 'url("/api/files/pic")',
				},
				{ id: "bs", _tag: "SetStyle", layer: "card", prop: "background-size", value: "cover" },
			],
			person(BEA, 32),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			// over the color the card has
			yield* page.expect(Locator.text("Image", { exact: true })).toExist()
			yield* page.expect(HtmlLocator.label("Background")).toHaveValue("#ffffff")
			yield* page.click(HtmlLocator.role("button", { name: "Edit fill 1" }))
			yield* page.change(HtmlLocator.label("Image fit"), "contain")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(card()["background-size"], "contain")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.click(HtmlLocator.role("button", { name: "Remove fill 1" }))
			yield* page.expect(HtmlLocator.label("Add image fill")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.isUndefined(card()["background-image"])
		// one neither reads, such as one that repeats, is written as CSS
		board.designs.edit(
			"f",
			0,
			[
				{
					id: "rg",
					_tag: "SetStyle",
					layer: "card",
					prop: "background-image",
					value: "repeating-linear-gradient(red, blue 10%)",
				},
			],
			person(BEA, 40),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page
				.expect(HtmlLocator.label("Fill 1"))
				.toHaveValue("repeating-linear-gradient(red, blue 10%)")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("deletes the page shown when it is not the only one, and shows the one before it", async () => {
		const { board, layer } = seeded()
		const remove = HtmlLocator.role("button", { name: "Delete page" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(Locator.text("Hello there")).toExist()
			yield* page.expect(remove).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Add a page" }))
			yield* page.expect(HtmlLocator.role("button", { name: "Page 2" })).toExist()
			yield* page.click(remove)
			yield* page.expect(HtmlLocator.role("button", { name: "Page 2" })).toBeAbsent()
			yield* page.expect(Locator.text("Hello there")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(board.designs.html("f").length, 1)
	})

	it("says where a layer let go over another goes", () => {
		const layers = [
			plain("a", "frame", null, "b"),
			plain("b", "frame", null, "d"),
			plain("one", "text", "a", "b"),
			plain("two", "text", "a", "d"),
			plain("deep", "frame", "a", "f"),
		]
		// before a layer beside it: between the one before and it
		const first = dropped(layers, "two", "one", "before")
		assert.deepStrictEqual(first?.home, { parent: "a" })
		assert.isTrue((first?.place ?? "") < "b")
		// into another frame: at its end
		assert.deepStrictEqual(dropped(layers, "one", "b", "inside")?.home, { parent: "b" })
		// a text let go beside a top frame goes inside it: only a frame stands on a page
		assert.deepStrictEqual(dropped(layers, "one", "b", "after")?.home, { parent: "b" })
		// a frame let go beside a top frame stands on the page after it
		const stood = dropped(layers, "deep", "b", "after")
		assert.deepStrictEqual(stood?.home, { page: "p" })
		assert.isTrue((stood?.place ?? "") > "d")
		// never onto itself, into what is in it, or into what is not a frame
		assert.isUndefined(dropped(layers, "a", "deep", "inside"))
		assert.isUndefined(dropped(layers, "a", "a", "before"))
		assert.isUndefined(dropped(layers, "two", "one", "inside"))
	})

	// SEEN: two rows picked and dragged into a frame: only the one under the pointer went
	it("takes every layer picked where one of them is let go, in the order they stand", () => {
		const layers = [
			plain("a", "frame", null, "b"),
			plain("b", "frame", null, "d"),
			plain("one", "text", "a", "b"),
			plain("two", "text", "a", "d"),
			plain("three", "text", "a", "f"),
			plain("box", "frame", "a", "h"),
			plain("in", "text", "box", "b"),
		]
		// where each stands after the moves, as the list of what its frame holds
		const held = (
			ids: ReadonlyArray<string>,
			over: string,
			where: "before" | "after" | "inside",
		) => {
			const moves = droppedTogether(layers, new Set(ids), over, where)
			const homes = new Map(moves.map((move) => [move.layer, move]))
			const at = layers.map((each) => {
				const move = homes.get(each.id)
				return move === undefined
					? { id: each.id, parent: each.parent, place: each.place }
					: {
							id: each.id,
							parent: "parent" in move.home ? move.home.parent : null,
							place: move.place,
						}
			})
			return (parent: string | null) =>
				at
					.filter((each) => each.parent === parent)
					.toSorted((x, y) => (x.place < y.place ? -1 : 1))
					.map((each) => each.id)
		}
		const picked = ["three", "one"]
		assert.deepStrictEqual(held(picked, "box", "inside")("box"), ["in", "one", "three"])
		assert.deepStrictEqual(held(picked, "in", "after")("box"), ["in", "one", "three"])
		assert.deepStrictEqual(held(picked, "in", "before")("box"), ["one", "three", "in"])
		// beside a top frame a text goes inside it, in the same order
		assert.deepStrictEqual(held(picked, "b", "after")("b"), ["one", "three"])
		// one held in another picked goes with it, and the one they are let go over stays
		assert.deepStrictEqual(held(["box", "in"], "b", "after")(null), ["a", "b", "box"])
		assert.deepStrictEqual(held(["one", "two"], "two", "after")("a"), [
			"two",
			"one",
			"three",
			"box",
		])
		// one that cannot go there keeps them all
		assert.lengthOf(droppedTogether(layers, new Set(["one", "box"]), "in", "after"), 0)
	})

	it("sizes a frame on the page as a named screen", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.change(HtmlLocator.label("Screen"), "Desktop")
			yield* page
				.expect(
					Locator.inside(
						HtmlLocator.role("region", { name: "Layout" }),
						HtmlLocator.label("Width"),
					),
				)
				.toHaveValue("1440")
			yield* page.expect(HtmlLocator.label("Min height")).toHaveValue("1024")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const card = read(board).find((each) => each.id === "card")
		assert.strictEqual(card?.styles["width"], "1440px")
		assert.strictEqual(card?.styles["min-height"], "1024px")
	})

	it("zooms by the shortcuts, and back to 100%", async () => {
		const { layer } = seeded()
		const canvas = HtmlLocator.role("application", { name: "Canvas" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(Locator.text("Hello there")).toExist()
			yield* page.keydown(canvas, "=", { meta: true })
			yield* page.expect(Locator.text("150%")).toExist()
			yield* page.keydown(canvas, "-", { meta: true })
			yield* page.keydown(canvas, "-", { meta: true })
			yield* page.expect(Locator.text("75%")).toExist()
			yield* page.keydown(canvas, "0", { meta: true })
			yield* page.expect(Locator.text("100%")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN: the zoom's keys and buttons zoomed about the stage's corner, and Mod+0 went back to the
	// page's start, so what you were looking at went off the screen
	it("zooms about the middle of the stage, or of what is picked, and keeps your place", async () => {
		const { layer } = seeded()
		const canvas = HtmlLocator.role("application", { name: "Canvas" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(Locator.text("Hello there")).toExist()
			yield* page.mounted(Track, { _tag: "Viewed", width: 1000, height: 800, all: null })
			const camera = () =>
				cameraOf(String(page.root.get(Locator.attr("data-plane", "")).attrs?.["style"]))
			/** The point of the page under a point of the stage. */
			const under = (at: { x: number; y: number }) => {
				const { x, y, zoom } = camera()
				return { x: x + at.x / zoom, y: y + at.y / zoom }
			}
			const stays = (was: { x: number; y: number }, at: { x: number; y: number }, said: string) => {
				const now = under(at)
				assert.closeTo(now.x, was.x, 0.01, said)
				assert.closeTo(now.y, was.y, 0.01, said)
			}
			const key = (pressed: string) => page.keydown(canvas, pressed, { meta: true })
			// moved away from the start, so going back there would show
			yield* page.mounted(Track, {
				_tag: "ScrolledWheel",
				x: 0,
				y: 0,
				dx: 300,
				dy: 200,
				zoom: false,
			})
			const middle = { x: 500, y: 400 }
			const was = under(middle)
			const start = camera()
			for (const pressed of ["=", "=", "=", "=", "=", "-", "-", "-", "-", "-"]) {
				yield* key(pressed)
				stays(was, middle, pressed)
			}
			assert.closeTo(camera().x, start.x, 0.01)
			assert.closeTo(camera().y, start.y, 0.01)
			assert.strictEqual(camera().zoom, start.zoom)
			yield* key("=")
			yield* key("0")
			assert.strictEqual(camera().zoom, 1)
			stays(was, middle, "100%")
			yield* page.click(zoomLevel("100%"))
			yield* page.click(HtmlLocator.role("menuitem", { name: "200%" }))
			yield* page.expect(zoomLevel("200%")).toExist()
			assert.strictEqual(camera().zoom, 2)
			stays(was, middle, "200%")
			// a layer picked: its own middle stays
			yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
			yield* page.mounted(Track, {
				_tag: "Measured",
				box: { x: 100, y: 60, width: 200, height: 40 },
				lie: { width: 200, height: 40, turn: 0 },
			})
			const picked = under({ x: 200, y: 80 })
			yield* key("-")
			stays(picked, { x: 200, y: 80 }, "picked")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("zooms about the picked layers' shared middle, and not one that is out of sight", () => {
		const view = { width: 1000, height: 800 }
		assert.deepStrictEqual(zoomPivot(view, []), { x: 500, y: 400 })
		assert.deepStrictEqual(zoomPivot(view, [boxAt(100, 60)]), { x: 150, y: 80 })
		assert.deepStrictEqual(zoomPivot(view, [boxAt(100, 60), boxAt(300, 260)]), { x: 250, y: 180 })
		assert.deepStrictEqual(zoomPivot(view, [boxAt(-900, 60)]), { x: 500, y: 400 })
		assert.deepStrictEqual(zoomPivot(null, [boxAt(100, 60)]), { x: 0, y: 0 })
	})

	it("outlines the layer pointed at on the canvas and its row, and a picked frame's texts", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(Locator.text("Hello there")).toExist()
			const line = () => String(page.root.get(drawnAs("title")).attrs?.["style"])
			assert.notInclude(line(), "outline")
			yield* page.mounted(Track, { _tag: "Hovered", layer: "title" })
			assert.match(line(), /outline:calc\(1px .*solid/u)
			yield* page.mounted(Track, { _tag: "Hovered", layer: null })
			assert.notInclude(line(), "outline")
			yield* page.click(layerRow("Card"))
			assert.match(line(), /outline:calc\(1px .*dotted/u)
			// the layer picked has its own outline, and no second one for being pointed at
			yield* page.click(layerRow("Hello there"))
			yield* page.mounted(Track, { _tag: "Hovered", layer: "title" })
			assert.notInclude(line(), "outline")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("lists every layer under the pointer, and picks the one chosen", async () => {
		const { layer } = seeded()
		const canvas = HtmlLocator.role("application", { name: "Canvas" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(Locator.text("Hello there")).toExist()
			yield* page.mounted(Track, { _tag: "Listed", layers: ["title", "card"] })
			yield* page.fire(canvas, "contextmenu", { clientX: 40, clientY: 40, button: 2 })
			yield* page.expect(HtmlLocator.role("menuitem", { name: "Hello there" })).toExist()
			yield* page.click(HtmlLocator.role("menuitem", { name: "Card" }))
			yield* page.expect(canvas).toHaveAttribute("data-selected", "card")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("opens a menu on a right click: for the layer there, for a row's, and for the empty canvas", async () => {
		const { board, layer } = seeded()
		const canvas = HtmlLocator.role("application", { name: "Canvas" })
		const at = { clientX: 40, clientY: 40, button: 2 }
		const title = () => read(board).find((each) => each.id === "title")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(Locator.text("Hello there")).toExist()
			yield* page.mounted(Track, { _tag: "AskedMenu", layer: "title" })
			yield* page.fire(canvas, "contextmenu", at)
			yield* page.expect(canvas).toHaveAttribute("data-selected", "title")
			// a text cannot be ungrouped, and nothing was copied to paste a look from
			yield* page.expect(item(/^Ungroup/u)).toHaveAttribute("aria-disabled", "true")
			yield* page.expect(item(/^Paste styles/u)).toHaveAttribute("aria-disabled", "true")
			yield* page.click(item(/^Hide/u))
			assert.isTrue(title()?.hidden)
			// its row in the list has the same menu, of that layer
			yield* page.click(layerRow("Card"))
			yield* page.fire(layerRow("Hello there"), "contextmenu", at)
			yield* page.expect(canvas).toHaveAttribute("data-selected", "title")
			yield* page.click(item(/^Delete/u))
			assert.isTrue(title() === undefined || title()?.deleted === true)
			// nothing there: what is done to the canvas
			yield* page.mounted(Track, { _tag: "AskedMenu", layer: null })
			yield* page.fire(canvas, "contextmenu", at)
			yield* page.expect(item(/^Delete/u)).toBeAbsent()
			yield* page.click(item(/^Select all/u))
			yield* page.expect(canvas).toHaveAttribute("data-selected", "card")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("unlocks every layer of the page by one key, and shows a hidden layer by the hide key", async () => {
		const { board, layer } = seeded()
		const key = { mod: true, shift: true, alt: false }
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Lock Card" }))
			yield* page.click(HtmlLocator.role("button", { name: "Lock Hello there" }))
			yield* page.expect(HtmlLocator.role("button", { name: "Unlock Card" })).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Unlock Hello there" })).toExist()
			yield* page.mounted(Track, {
				_tag: "PressedStageKey",
				...key,
				key: "Ò",
				code: "KeyL",
				alt: true,
			})
			yield* page.expect(HtmlLocator.role("button", { name: "Lock Card" })).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Lock Hello there" })).toExist()
			// hidden, picked in the list, it is shown again by the same key that hid it
			yield* page.click(HtmlLocator.role("button", { name: "Hide Hello there" }))
			yield* page.expect(HtmlLocator.role("button", { name: "Show Hello there" })).toExist()
			yield* page.mounted(Track, { _tag: "PressedLayer", layer: "title", shift: false })
			yield* page.mounted(Track, {
				_tag: "PressedStageKey",
				...key,
				key: "H",
				code: "KeyH",
			})
			yield* page.expect(HtmlLocator.role("button", { name: "Hide Hello there" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.isFalse(read(board).some((each) => each.locked))
	})

	it("folds a frame's layers away in the list, and opens it for a layer picked or named", async () => {
		const { layer } = seeded()
		const collapse = HtmlLocator.role("button", { name: "Collapse Card" })
		const expand = HtmlLocator.role("button", { name: "Expand Card" })
		const key = { mod: false, shift: false, alt: false }
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(layerRow("Hello there")).toExist()
			yield* page.click(collapse)
			yield* page.expect(layerRow("Hello there")).toBeAbsent()
			yield* page.expect(expand).toHaveAttribute("aria-expanded", "false")
			// picked on the canvas, its row is there to be seen
			yield* page.mounted(ShowPicked, "title")
			yield* page.expect(layerRow("Hello there")).toExist()
			yield* page.mounted(Track, {
				_tag: "PressedStageKey",
				...key,
				key: "¬",
				code: "KeyL",
				alt: true,
			})
			yield* page.expect(layerRow("Hello there")).toBeAbsent()
			yield* page.mounted(Track, { _tag: "PressedLayer", layer: "title", shift: false })
			yield* page.mounted(Track, {
				_tag: "PressedStageKey",
				...key,
				key: "r",
				code: "KeyR",
				mod: true,
			})
			yield* page.expect(HtmlLocator.label("Layer name")).toExist()
			yield* page.expect(collapse).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("copies, names, moves and deletes a page from its row in the list", async () => {
		const { board, layer } = seeded()
		const at = { clientX: 40, clientY: 40, button: 2 }
		const names = () =>
			board.designs
				.edit("f", 0, [], person(BEA, 9))
				.pages.toSorted((a, b) => (a.place < b.place ? -1 : 1))
				.map((each) => each.name)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(row("Page 1")).toHaveAttribute("aria-current", "page")
			yield* page.fire(row("Page 1"), "contextmenu", at)
			// the only page stays
			yield* page.expect(pageItem("Delete")).toHaveAttribute("aria-disabled", "true")
			yield* page.click(pageItem("Duplicate"))
			yield* page.expect(row("Page 1 copy")).toHaveAttribute("aria-current", "page")
			yield* page.expect(canvasText("Hello there")).toExist()
			yield* page.fire(row("Page 1 copy"), "dblclick")
			yield* page.change(HtmlLocator.label("Rename page"), "Drafts")
			yield* page.expect(row("Drafts")).toExist()
			const [first, second] = board.designs.edit("f", 0, [], person(BEA, 9)).pages
			const list = Locator.inside(
				HtmlLocator.role("region", { name: "Pages" }),
				HtmlLocator.role("list"),
			)
			yield* page.mounted(list, TreeDrag, {
				layer: second?.id ?? "",
				over: first?.id ?? "",
				where: "after",
			})
			yield* TestHost.settle
			assert.deepStrictEqual(names(), ["Drafts", "Page 1"])
			yield* page.fire(row("Drafts"), "contextmenu", at)
			yield* page.click(pageItem("Delete"))
			yield* page.expect(row("Page 1")).toHaveAttribute("aria-current", "page")
			yield* page.expect(row("Drafts")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("picks what a box was drawn around, adds to it with shift, and lets go for an empty one", async () => {
		const { layer } = seeded()
		const canvas = HtmlLocator.role("application", { name: "Canvas" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(Locator.text("Hello there")).toExist()
			yield* page.mounted(Track, { _tag: "Marqueed", layers: ["title"], adds: false })
			yield* page.expect(canvas).toHaveAttribute("data-selected", "title")
			yield* page.mounted(Track, { _tag: "Marqueed", layers: [], adds: true })
			yield* page.expect(canvas).toHaveAttribute("data-selected", "title")
			yield* page.mounted(Track, { _tag: "Marqueed", layers: [], adds: false })
			assert.isUndefined(page.root.get(canvas).attrs?.["data-selected"])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("picks the deepest layer always, once the File menu's choice says so", async () => {
		const { layer } = seeded()
		const canvas = HtmlLocator.role("application", { name: "Canvas" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(canvas).toHaveAttribute("data-deep", false)
			yield* page.click(HtmlLocator.role("button", { name: "File" }))
			yield* page.click(
				HtmlLocator.role("menuitemcheckbox", { name: "Click picks the deepest layer" }),
			)
			yield* page.expect(canvas).toHaveAttribute("data-deep", "")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// one zoom on every canvas: the kit's, whose level opens a menu; fitting is in it, not a button of its own
	it("fits from the zoom level's menu, with no Fit button beside it", async () => {
		const { layer } = seeded()
		const canvas = HtmlLocator.role("application", { name: "Canvas" })
		const zoom = HtmlLocator.role("group", { name: "Zoom" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(Locator.text("Hello there")).toExist()
			yield* page
				.expect(Locator.inside(zoom, HtmlLocator.role("button", { name: "Fit" })))
				.toBeAbsent()
			// the stage measured: everything on it fits at 100%
			yield* page.mounted(Track, {
				_tag: "Viewed",
				width: 1000,
				height: 800,
				all: { x: 100, y: 100, width: 400, height: 300 },
			})
			yield* page.keydown(canvas, "=", { meta: true })
			yield* page.click(zoomLevel("150%"))
			// the menu says the keys this canvas answers, as its keys sheet does: 100% is Mod+0 here
			yield* page
				.expect(HtmlLocator.role("menuitem", { name: "100%" }))
				.toHaveAttribute("aria-keyshortcuts", ariaShortcut("mod+0"))
			yield* page.click(HtmlLocator.role("menuitem", { name: "200%" }))
			yield* page.expect(zoomLevel("200%")).toExist()
			yield* page.click(zoomLevel("200%"))
			yield* page.click(HtmlLocator.role("menuitem", { name: "100%" }))
			yield* page.expect(zoomLevel("100%")).toExist()
			yield* page.keydown(canvas, "=", { meta: true })
			yield* page.click(zoomLevel("150%"))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Zoom to fit" }))
			yield* page.expect(zoomLevel("100%")).toExist()
			yield* page.expect(zoomLevel("150%")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("puts a page back where its person left it, in this browser, unless nothing of it is there", async () => {
		const place = { x: 40, y: 60, zoom: 2 }
		const camera = async (kept: Places, all: StageBox, level: string) => {
			const { layer } = seeded()
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(File, {})
				yield* page.expect(Locator.text("Hello there")).toExist()
				yield* page.mounted(Track, { _tag: "Viewed", width: 1000, height: 800, all })
				// what this browser kept, as the page's reading of it answers
				yield* page.mounted(ReadPlaces, kept)
				yield* TestHost.settle
				yield* page.expect(zoomLevel(level)).toExist()
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		}
		const frames = { x: 100, y: 100, width: 400, height: 300 }
		// SEEN by a newcomer: a reload went back to the start, whatever zoom and pan had been left
		await camera({ [FIRST_PAGE]: place }, frames, "200%")
		// nothing kept, or kept for another page: brought in as before
		await camera({}, frames, "100%")
		await camera({ elsewhere: place }, frames, "100%")
		// what was in view is gone from the page: the page is fitted, not opened on nothing
		await camera({ [FIRST_PAGE]: { x: 9000, y: 9000, zoom: 2 } }, frames, "100%")
	})

	it("keeps a page's place by itself, and takes it away where it is only where the page was put", () => {
		const fitted = { x: 0, y: 0, zoom: 1 }
		const moved = { x: 40, y: 60, zoom: 2 }
		assert.deepStrictEqual(withPlace({ other: fitted }, "p", moved, fitted), {
			other: fitted,
			p: moved,
		})
		// back where the page was brought in to: no place of its person's any more
		assert.deepStrictEqual(withPlace({ other: moved, p: moved }, "p", fitted, fitted), {
			other: moved,
		})
	})

	it("keeps where a person looked, and nothing else, as the view rests", () => {
		const first = { x: 0, y: 0, zoom: 1 }
		const moved = { x: 40, y: 60, zoom: 2 }
		assert.isTrue(
			stillOnPage(moved, { x: 50, y: 70, width: 100, height: 100 }, { width: 1000, height: 800 }),
		)
		assert.isFalse(
			stillOnPage(
				moved,
				{ x: 9000, y: 9000, width: 100, height: 100 },
				{ width: 1000, height: 800 },
			),
		)
		assert.isFalse(
			stillOnPage(
				{ ...moved, zoom: 0 },
				{ x: 0, y: 0, width: 10, height: 10 },
				{ width: 1000, height: 800 },
			),
		)
		// the stage's own pixels, as the page lies under the camera it was measured with
		assert.deepStrictEqual(
			boardBox({ x: 10, y: 20, zoom: 2 }, { x: 100, y: 100, width: 400, height: 300 }),
			{
				x: 60,
				y: 70,
				width: 200,
				height: 150,
			},
		)
		assert.deepStrictEqual(boardBox(first, { x: 5, y: 5, width: 5 }), {
			x: 5,
			y: 5,
			width: 5,
			height: 0,
		})
	})

	it("hides a layer from the canvas and locks it, from its row in the list", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(Locator.text("Hello there")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Hide Card" }))
			yield* page.expect(HtmlLocator.role("button", { name: "Show Card" })).toExist()
			yield* page
				.expect(
					Locator.inside(
						HtmlLocator.role("application", { name: "Canvas" }),
						Locator.text("Hello there"),
					),
				)
				.toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Show Card" }))
			yield* page.click(HtmlLocator.role("button", { name: "Lock Card" }))
			yield* page.expect(HtmlLocator.role("button", { name: "Unlock Card" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const card = read(board).find((each) => each.id === "card")
		assert.deepStrictEqual([card?.hidden, card?.locked], [false, true])
	})

	it("renames a layer in its row", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.keydown(HtmlLocator.role("button", { name: "Card" }), "F2")
			yield* page.change(HtmlLocator.label("Layer name"), "Sign in card")
			yield* page.expect(HtmlLocator.role("button", { name: "Sign in card" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(read(board).find((each) => each.id === "card")?.name, "Sign in card")
	})

	// a browser says a field's change as the field leaves the page, so after Escape closed it
	it("keeps a layer's name when Escape gives up what was typed in its row", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.keydown(HtmlLocator.role("button", { name: "Card" }), "F2")
			// the field as it was, before Escape takes it off the page
			const field = page.root.get(HtmlLocator.label("Layer name"))
			assert(field._tag === "Element")
			const { handlers, dispatch } = field
			yield* page.keydown(HtmlLocator.label("Layer name"), "Escape")
			yield* page.expect(HtmlLocator.label("Layer name")).toBeAbsent()
			dispatch?.("change", handlers["change"], { value: "abc" })
			yield* TestHost.settle
			yield* page.expect(HtmlLocator.role("button", { name: "Card" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(read(board).find((each) => each.id === "card")?.name, "Card")
	})

	it("shows the comments on its layers, and opens a comment's layer", async () => {
		const { board, layer } = seeded()
		board.messages.post(
			{
				id: "c1",
				homeType: "doc",
				home: "f",
				body: "Make the title bigger",
				spot: { quote: "Hello there", at: 1, item: "title" },
			},
			person(BEA, 9),
			"k9",
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			// the layer's row counts its open comment
			yield* page.expect(HtmlLocator.label("1 open comment")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Comments 1" }))
			yield* page.expect(HtmlLocator.role("complementary", { name: "Comments" })).toExist()
			yield* page.expect(HtmlLocator.role("complementary", { name: "Inspector" })).toBeAbsent()
			yield* page.expect(Locator.text("Make the title bigger")).toExist()
			// its quoted layer, pressed, selects the layer
			yield* page.click(
				HtmlLocator.role("button", { name: "Hello there" }).pipe(
					Locator.inside(HtmlLocator.role("complementary", { name: "Comments" })),
				),
			)
			yield* page
				.expect(
					HtmlLocator.role("button", { name: /^Hello there/ }).pipe(
						Locator.inside(HtmlLocator.role("region", { name: "Layers" })),
					),
				)
				.toHaveAttribute("aria-pressed", "true")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("keeps a comment's pin where it was put once its layer is deleted, and opens it from there", async () => {
		const { board, layer } = seeded()
		board.messages.post(
			{
				id: "c1",
				homeType: "doc",
				home: "f",
				body: "Make the title bigger",
				spot: {
					quote: "Hello there",
					at: 1,
					item: "title",
					place: { page: FIRST_PAGE, x: 40, y: 24 },
				},
			},
			person(BEA, 9),
			"k9",
		)
		board.designs.change(
			"f",
			[{ id: "o9", _tag: "SetLayer", layer: "title", slot: "deleted", value: "1" }],
			person(BEA, 10),
			"k10",
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			// the layer is gone from the canvas, and its comment's pin is still on the page
			yield* page.expect(canvasText("Hello there")).toBeAbsent()
			const pin = HtmlLocator.role("button", {
				name: "Open comment on Hello there, a layer since deleted",
			})
			yield* page.expect(pin).toExist()
			// pressed, it opens what was said
			yield* page.click(pin)
			yield* page.expect(HtmlLocator.role("complementary", { name: "Comments" })).toExist()
			yield* page.expect(Locator.text("Make the title bigger")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("pins a comment to the layer clicked with the comment tool, or to a point of the page", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			const tool = toolInBar("Comment")
			const box = HtmlLocator.role("group", { name: "New comment" })
			const field = HtmlLocator.role("combobox", { name: "Write a comment" })
			const send = HtmlLocator.role("button", { name: "Send" }).pipe(Locator.inside(box))
			yield* page.click(tool)
			yield* page.expect(tool).toHaveAttribute("aria-pressed", "true")
			// what was said already shows beside the canvas
			yield* page.expect(HtmlLocator.role("complementary", { name: "Comments" })).toExist()
			yield* page.expect(box).toBeAbsent()
			yield* page.mounted(Track, { _tag: "CommentedAt", x: 30, y: 20, layer: "title" })
			yield* page.expect(box).toExist()
			yield* page.type(field, "Make it bigger")
			yield* page.click(send)
			// the tool stays in hand for the next: on no layer, it is about the point
			yield* page.expect(box).toBeAbsent()
			yield* page.expect(tool).toHaveAttribute("aria-pressed", "true")
			yield* page.mounted(Track, { _tag: "CommentedAt", x: 400, y: 300, layer: null })
			yield* page.type(field, "Room for a footer here")
			yield* page.click(send)
			const pin = HtmlLocator.role("button", { name: /^Open comment at a point on/ })
			yield* page.expect(pin).toExist()
			// Escape lets the tool go, and shift+C the pins
			const press = { mod: false, alt: false }
			yield* page.mounted(Track, {
				_tag: "PressedStageKey",
				key: "Escape",
				code: "Escape",
				shift: false,
				...press,
			})
			yield* page.expect(tool).toHaveAttribute("aria-pressed", "false")
			yield* page.mounted(Track, {
				_tag: "PressedStageKey",
				key: "C",
				code: "KeyC",
				shift: true,
				...press,
			})
			yield* page.expect(pin).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const [first, second] = board.messages.thread("doc", "f").map((each) => each.spot)
		assert.strictEqual(first?.item, "title")
		assert.isDefined(first?.place)
		assert.isUndefined(second?.item)
		assert.strictEqual(second?.place?.page, FIRST_PAGE)
	})

	it("brings a pin that is out of sight to the middle of the stage, and leaves one in sight alone", () => {
		const camera = { x: 0, y: 0, zoom: 2 }
		const view = { width: 800, height: 600 }
		// at zoom 2 the stage shows 400 by 300 of the page: 500, 100 is off to the right
		assert.deepStrictEqual(centredOn(camera, view, { x: 500, y: 100 }), { x: 300, y: -50, zoom: 2 })
		assert.deepStrictEqual(centredOn(camera, view, { x: 100, y: 100 }), camera)
		// before the stage has said its size, the view stays
		assert.deepStrictEqual(centredOn(camera, null, { x: 5000, y: 5000 }), camera)
	})

	it("brings a design wider than a phone's page in to its width, its top where it starts", () => {
		const first = { x: -64, y: -56, zoom: 1 }
		// a 390 frame drawn at 64, 56 on a 390 page: in to 358 wide, centred, 16 from the top
		const fitted = widthFitted(first, { x: 64, y: 56, width: 390 }, 390)
		assert.closeTo(fitted.zoom, 358 / 390, 1e-9)
		assert.closeTo((0 - fitted.x) * fitted.zoom, 16, 1e-9)
		assert.closeTo((0 - fitted.y) * fitted.zoom, 56, 1e-9)
		// a 320 frame at 64 on a 390 page ends 6 from the edge: it comes in, centred, at its own size
		const phone = widthFitted(first, { x: 64, y: 56, width: 320 }, 390)
		assert.strictEqual(phone.zoom, 1)
		assert.closeTo((0 - phone.x) * phone.zoom, 35, 1e-9)
		// what fits already keeps the view: 100%, never zoomed up to fill the page
		assert.deepStrictEqual(widthFitted(first, { x: 64, y: 56, width: 300 }, 1280), first)
		assert.isAtMost(widthFitted(first, { x: -20, y: 56, width: 100 }, 1280).zoom, 1)
	})

	it("opens on all of a design, or on a phone on its first frame", () => {
		const [all, first] = ["all", "first"]
		assert.strictEqual(openedOn({ width: 1280, all, first }), "all")
		assert.strictEqual(openedOn({ width: 390, all, first }), "first")
		// the same measure tells a phone, which shows no handles on a layer: it changes nothing there
		assert.isTrue(onAPhone({ width: 390 }))
		assert.isFalse(onAPhone({ width: 1280 }))
		assert.isFalse(onAPhone(null))
		assert.strictEqual(openedOn({ width: 390, all }), "all")
	})

	it("frames a design once, when first measured, and never a view the person moved", () => {
		const first = { x: -64, y: -56, zoom: 1 }
		const wide = { x: 64, y: 56, width: 1440 }
		// first measured: brought in to the page
		const opened = framedOnView(first, "waiting", wide, { width: 1280, height: 800 }, first)
		assert.strictEqual(opened.framing, "done")
		assert.isBelow(opened.camera.zoom, 1)
		// measured again after the person zoomed or panned: theirs
		const theirs = { x: 10, y: 20, zoom: 1.5 }
		assert.deepStrictEqual(
			framedOnView(theirs, "done", wide, { width: 1280, height: 800 }, first),
			{
				camera: theirs,
				framing: "done",
			},
		)
		// zoomed before the first measure came: theirs too
		assert.deepStrictEqual(
			framedOnView(theirs, "waiting", wide, { width: 1280, height: 800 }, first),
			{
				camera: theirs,
				framing: "done",
			},
		)
		// a screen size just picked for a frame: brought in though the view was theirs
		const asked = framedOnView(theirs, "asked", wide, { width: 1280, height: 800 }, first)
		assert.strictEqual(asked.framing, "done")
		assert.closeTo(asked.camera.zoom, (1280 - 32) / (1440 / 1.5), 1e-9)
		// asked before anything is measured: still asked
		assert.strictEqual(
			framedOnView(theirs, "asked", null, { width: 1280, height: 800 }, first).framing,
			"asked",
		)
		// nothing measured yet: wait
		assert.deepStrictEqual(
			framedOnView(first, "waiting", null, { width: 1280, height: 800 }, first),
			{
				camera: first,
				framing: "waiting",
			},
		)
	})

	it("brings a frame taller than the page in whole, and a long page only to its width", () => {
		const first = { x: -64, y: -56, zoom: 1 }
		// a phone's frame, 390 by 844, on a stage 900 by 700: its foot would be under the tools
		const phone = widthFitted(first, { x: 64, y: 56, width: 390, height: 844 }, 900, 700)
		assert.closeTo(phone.zoom, (700 - FIT_HEAD - FIT_FOOT) / 844, 1e-9)
		// whole, centred side to side, under its name
		assert.closeTo((0 - phone.y) * phone.zoom, FIT_HEAD, 1e-9)
		assert.closeTo((0 - phone.x) * phone.zoom, (900 - 390 * phone.zoom) / 2, 1e-9)
		// a long page, more than twice the stage: to its width alone, its top where it starts
		const long = widthFitted(first, { x: 64, y: 56, width: 390, height: 4000 }, 900, 700)
		assert.deepStrictEqual(long, first)
		// a frame that fits whole keeps the view
		assert.deepStrictEqual(
			widthFitted(first, { x: 64, y: 56, width: 390, height: 400 }, 900, 700),
			first,
		)
	})

	it("names in its header what the file is in: its project, then what it sits under, then the file", () => {
		const flows = { title: "Flows", prefix: "KIR" }
		assert.deepStrictEqual(
			labels(
				designTrail({
					...flows,
					project: { id: "p1", title: "Billing v2" },
					under: { type: "doc", id: "d1", title: "Spec" },
				}),
			),
			["Billing v2", "Spec", "Flows"],
		)
		const onIssue = designTrail({
			...flows,
			project: undefined,
			under: { type: "issue", number: 12, title: "Checkout" },
		})
		assert.deepStrictEqual(labels(onIssue), ["KIR-12 Checkout", "Flows"])
		assert.include(onIssue[0]?.href ?? "", "KIR-12")
		// in neither, it is one of the designs; the file itself is never a link
		const alone = designTrail({ ...flows, project: undefined, under: null })
		assert.deepStrictEqual(labels(alone), ["Designs", "Flows"])
		assert.isUndefined(alone[1]?.href)
	})

	// SEEN at 390 wide: "Designs ›" and the name beside Share, File, Present and Comments ran 17px past the
	// edge, so Comments was cut. The way back is the drawer's: the header has room for the name alone
	it("is the file's name alone on a phone", () => {
		const trail = designTrail({
			title: "Flows",
			prefix: "KIR",
			project: { id: "p1", title: "Billing v2" },
			under: { type: "doc", id: "d1", title: "Spec" },
			phone: true,
		})
		assert.deepStrictEqual(labels(trail), ["Flows"])
	})

	it("widens a selection with shift: adds, takes away, and hands the inspector on", () => {
		assert.deepStrictEqual(widened(null, [], "a"), { selected: "a", also: [] })
		assert.deepStrictEqual(widened("a", [], "b"), { selected: "a", also: ["b"] })
		assert.deepStrictEqual(widened("a", ["b"], "c"), { selected: "a", also: ["b", "c"] })
		assert.deepStrictEqual(widened("a", ["b", "c"], "b"), { selected: "a", also: ["c"] })
		assert.deepStrictEqual(widened("a", ["b", "c"], "a"), { selected: "b", also: ["c"] })
		assert.deepStrictEqual(widened("a", [], "a"), { selected: null, also: [] })
	})

	it("selects every layer a click could pick beside the selected one with mod+A, or every frame", async () => {
		const { board, layer } = seeded()
		board.designs.edit(
			"f",
			0,
			[
				{
					id: "a1",
					_tag: "AddLayer",
					layer: "side",
					kind: "frame",
					home: { page: FIRST_PAGE },
					place: "j",
					name: "Side",
				},
				{
					id: "a2",
					_tag: "AddLayer",
					layer: "sub",
					kind: "text",
					home: { parent: "card" },
					place: "j",
					content: "Under it",
				},
				{
					id: "a3",
					_tag: "AddLayer",
					layer: "fixed",
					kind: "text",
					home: { parent: "card" },
					place: "k",
					content: "Kept still",
				},
				{ id: "a4", _tag: "SetLayer", layer: "fixed", slot: "locked", value: "1" },
			],
			person(BEA, 30),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			const canvas = HtmlLocator.role("application", { name: "Canvas" })
			yield* page.expect(Locator.text("Hello there")).toExist()
			// nothing selected: every frame on the page
			yield* page.keydown(canvas, "a", { meta: true, code: "KeyA" })
			yield* page.expect(canvas).toHaveAttribute("data-selected", "card")
			yield* page.expect(canvas).toHaveAttribute("data-also", "side")
			// a layer selected: every layer beside it in its frame, but not a locked one
			yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
			yield* page.keydown(canvas, "a", { meta: true, code: "KeyA" })
			yield* page.expect(canvas).toHaveAttribute("data-selected", "title")
			yield* page.expect(canvas).toHaveAttribute("data-also", "sub")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("names one layer in the panel, and says how many when several are picked", async () => {
		const { board, layer } = seeded()
		board.designs.edit(
			"f",
			0,
			[
				{
					id: "a1",
					_tag: "AddLayer",
					layer: "sub",
					kind: "text",
					home: { parent: "card" },
					place: "j",
					content: "Under it",
				},
			],
			person(BEA, 30),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			const canvas = HtmlLocator.role("application", { name: "Canvas" })
			const name = HtmlLocator.role("textbox", { name: "Name" })
			yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
			// it has no name of its own: its words stand in for one
			yield* page.expect(name).toHaveAttribute("placeholder", "Hello there")
			// two layers picked: no one name to show or to type over both
			yield* page.keydown(canvas, "a", { meta: true, code: "KeyA" })
			yield* page.expect(canvas).toHaveAttribute("data-also", "sub")
			yield* page.expect(name).toHaveValue("")
			yield* page.expect(name).toHaveAttribute("placeholder", "2 layers")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("offers Tidy up beside the Align buttons once two layers are picked, and not for one", async () => {
		const { board, layer } = seeded()
		board.designs.edit(
			"f",
			0,
			[
				{
					id: "a1",
					_tag: "AddLayer",
					layer: "sub",
					kind: "text",
					home: { parent: "card" },
					place: "j",
					content: "Under it",
				},
			],
			person(BEA, 30),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			const canvas = HtmlLocator.role("application", { name: "Canvas" })
			const tidy = HtmlLocator.role("button", { name: "Tidy up" })
			yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
			yield* page.expect(tidy).toBeAbsent()
			yield* page.keydown(canvas, "a", { meta: true, code: "KeyA" })
			yield* page.expect(canvas).toHaveAttribute("data-also", "sub")
			yield* page.expect(tidy).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says Mixed for what the layers picked do not share, and a value typed goes on all of them", async () => {
		const { board, layer } = seeded()
		board.designs.edit(
			"f",
			0,
			[
				{
					id: "a1",
					_tag: "AddLayer",
					layer: "sub",
					kind: "text",
					home: { parent: "card" },
					place: "j",
					content: "Under it",
					styles: { color: "red", width: "50px" },
				},
			],
			person(BEA, 30),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			const canvas = HtmlLocator.role("application", { name: "Canvas" })
			const size = HtmlLocator.label("Font size")
			yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
			yield* page.expect(size).toHaveValue("20")
			yield* page.keydown(canvas, "a", { meta: true, code: "KeyA" })
			yield* page.expect(canvas).toHaveAttribute("data-also", "sub")
			// one holds a size and the other does not; both are red
			yield* page.expect(size).toHaveValue("")
			yield* page.expect(size).toHaveAttribute("placeholder", "Mixed")
			yield* page.expect(HtmlLocator.label("Color")).toHaveValue("red")
			// a size one holds and the other does not says so too, as the field for it
			yield* page
				.expect(HtmlLocator.role("textbox", { name: "Width" }))
				.toHaveAttribute("placeholder", "Mixed")
			yield* page.change(size, "32px")
			yield* page.expect(size).toHaveValue("32")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("finds a layer by its name from the top of the layers, and picks it from there", async () => {
		const { board, layer } = seeded()
		board.designs.edit(
			"f",
			0,
			[
				{
					id: "a1",
					_tag: "AddLayer",
					layer: "sub",
					kind: "text",
					home: { parent: "card" },
					place: "j",
					content: "Under it",
				},
			],
			person(BEA, 30),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			const canvas = HtmlLocator.role("application", { name: "Canvas" })
			const find = HtmlLocator.role("searchbox", { name: "Find a layer" })
			const row = (name: string) =>
				Locator.inside(
					HtmlLocator.role("region", { name: "Layers" }),
					HtmlLocator.role("button", { name }),
				)
			yield* page.expect(row("Hello there")).toExist()
			yield* page.expect(row("Under it")).toExist()
			yield* page.type(find, "under")
			yield* page.expect(row("Under it")).toExist()
			yield* page.expect(row("Hello there")).toBeAbsent()
			yield* page.click(row("Under it"))
			yield* page.expect(canvas).toHaveAttribute("data-selected", "sub")
			yield* page.type(find, "zebra")
			yield* page.expect(Locator.text("No layer has that in its name.")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("copies and cuts every layer picked, in their order, and a paste brings them all back", async () => {
		const { board, layer } = seeded()
		board.designs.edit(
			"f",
			0,
			[
				{
					id: "a1",
					_tag: "AddLayer",
					layer: "sub",
					kind: "text",
					home: { parent: "card" },
					place: "j",
					content: "Under it",
				},
			],
			person(BEA, 30),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			const canvas = HtmlLocator.role("application", { name: "Canvas" })
			// the lower one selected first: the copy still has them as they stand in the frame
			yield* page.click(HtmlLocator.role("button", { name: "Under it" }))
			yield* page.keydown(canvas, "a", { meta: true, code: "KeyA" })
			yield* page.expect(canvas).toHaveAttribute("data-also", "title")
			// what a copy or a cut puts on the clipboard
			const stage = page.root.get(canvas)
			assert(stage._tag === "Element")
			const html = stage.attrs["data-html"] ?? ""
			assert.match(html, /Hello there[\s\S]*Under it/u)
			yield* page.mounted(Track, { _tag: "CutLayer" })
			yield* page.expect(HtmlLocator.role("button", { name: "Hello there" })).toBeAbsent()
			yield* page.expect(HtmlLocator.role("button", { name: "Under it" })).toBeAbsent()
			yield* page.mounted(Track, { _tag: "Pasted", html, near: null })
			yield* page.expect(HtmlLocator.role("button", { name: "Hello there" })).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Under it" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(
			read(board)
				.filter((each) => !each.deleted && each.parent === "card")
				.toSorted((one, other) => (one.place < other.place ? -1 : 1))
				.map((each) => each.content),
			["Hello there", "Under it"],
		)
	})

	it("copies a layer's look and puts it on another, by the keys", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			const canvas = HtmlLocator.role("application", { name: "Canvas" })
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.keydown(canvas, "ç", { meta: true, alt: true, code: "KeyC" })
			yield* page.click(HtmlLocator.role("button", { name: /^Hello there/ }))
			yield* page.keydown(canvas, "√", { meta: true, alt: true, code: "KeyV" })
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		// the title now looks as the card did: its own color and size gone, the card's taken
		assert.deepStrictEqual(read(board).find((each) => each.id === "title")?.styles, {
			display: "flex",
			"background-color": "#ffffff",
		})
	})

	it("offers the design's own colors in a picker, the most used first", async () => {
		assert.deepStrictEqual(
			colorsIn([
				styled("a", { color: "#FF0000", "background-color": "#ffffff" }),
				styled("b", { "border-top-color": "#ff0000", "font-size": "12px" }),
				styled("c", { color: "red", "background-color": "#00ff0080" }),
				styled("d", { color: "#123456" }, true),
			]),
			["#ff0000", "#00ff0080", "#ffffff"],
		)
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.click(HtmlLocator.role("button", { name: "Pick background" }))
			// the title's red and the card's white are there to pick again
			yield* page.expect(HtmlLocator.role("button", { name: "red" })).toBeAbsent()
			yield* page.expect(HtmlLocator.role("button", { name: "#ffffff" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("puts the picked layers beside each other in a frame where the first stood", () => {
		const layers = [
			plain("a", "frame", null, "i"),
			plain("x", "text", "a", "a"),
			plain("b", "text", "a", "b"),
			plain("c", "text", "a", "c"),
			{ ...plain("d", "text", "a", "d"), locked: false },
			{ ...plain("e", "text", "a", "e"), locked: true },
			plain("f", "text", "x", "a"),
		]
		const grouping = grouped(layers, ["d", "b", "e", "f"])
		assert.deepStrictEqual(grouping?.home, { parent: "a" })
		assert.deepStrictEqual(grouping?.direction, "column")
		// in their order, and not the locked one nor one held elsewhere
		assert.deepStrictEqual(
			grouping?.members.map((member) => member.layer),
			["b", "d"],
		)
		assert.ok(grouping !== undefined && grouping.place > "a" && grouping.place < "b")
		assert.deepStrictEqual(grouped(layers, ["e"]), undefined)
		// frames straight on a page are grouped as a row
		assert.deepStrictEqual(grouped(layers, ["a"])?.direction, "row")
	})

	it("takes a frame apart: what it held goes where it stood", () => {
		const layers = [
			plain("a", "frame", null, "i"),
			plain("g", "frame", "a", "b"),
			plain("n", "text", "a", "c"),
			plain("b", "text", "g", "a"),
			plain("d", "text", "g", "b"),
		]
		const changes = ungrouped(layers, "g")
		assert.deepStrictEqual(
			changes.map((change) => [change._tag, "layer" in change ? change.layer : ""]),
			[
				["MoveLayer", "b"],
				["MoveLayer", "d"],
				["SetLayer", "g"],
			],
		)
		const places = changes.flatMap((change) => (change._tag === "MoveLayer" ? [change.place] : []))
		assert.ok(places[0]! > "b" && places[0]! < places[1]! && places[1]! < "c")
		assert.deepStrictEqual(ungrouped(layers, "n"), [])
		assert.deepStrictEqual(ungrouped(layers.slice(0, 3), "g"), [])
	})

	it("wraps in a frame by the keys, and takes the frame apart again", async () => {
		const { board, layer } = seeded()
		const canvas = HtmlLocator.role("application", { name: "Canvas" })
		const title = () => read(board).find((each) => each.id === "title")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: /^Hello there/ }))
			yield* page.keydown(canvas, "A", { shift: true, code: "KeyA" })
			const around = read(board).find((each) => each.id === title()?.parent)
			assert.deepStrictEqual([around?.name, around?.parent], ["Frame", "card"])
			assert.strictEqual(around?.styles["display"], "flex")
			// the new frame is what is picked
			yield* page.keydown(canvas, "G", { meta: true, shift: true, code: "KeyG" })
			assert.strictEqual(title()?.parent, "card")
			assert.ok(!read(board).some((each) => each.id === around?.id && each.deleted !== true))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("lines a flex frame's layers up by one square, and sets its direction, wrap and clip", async () => {
		const { board, layer } = seeded()
		const card = () => read(board).find((each) => each.id === "card")?.styles ?? {}
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(layerRow("Card"))
			yield* page.click(HtmlLocator.role("radio", { name: "↓" }))
			yield* page.click(HtmlLocator.role("button", { name: "Bottom center" }))
			assert.deepInclude(card(), {
				"flex-direction": "column",
				"justify-content": "flex-end",
				"align-items": "center",
			})
			yield* page
				.expect(HtmlLocator.role("button", { name: "Bottom center" }))
				.toHaveAttribute("aria-pressed", "true")
			yield* page.click(HtmlLocator.role("switch", { name: "Space between" }))
			yield* page.click(HtmlLocator.role("switch", { name: "Wrap" }))
			yield* page.click(HtmlLocator.role("switch", { name: "Clip content" }))
			assert.deepInclude(card(), {
				"justify-content": "space-between",
				"flex-wrap": "wrap",
				"overflow-x": "hidden",
				"overflow-y": "hidden",
			})
			yield* page.keydown(HtmlLocator.role("application", { name: "Canvas" }), "ç", {
				code: "KeyC",
				alt: true,
			})
			yield* TestHost.settle
			assert.isUndefined(card()["overflow-x"])
			// and it can stop laying them out
			yield* page.click(HtmlLocator.role("radio", { name: "Freeform" }))
			assert.strictEqual(card()["display"], "block")
			yield* page.expect(HtmlLocator.role("button", { name: "Bottom center" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("stops a frame laying its layers out and starts it again, each time by one key", async () => {
		const { board, layer } = seeded()
		const canvas = HtmlLocator.role("application", { name: "Canvas" })
		const styles = (id: string) => read(board).find((each) => each.id === id)?.styles ?? {}
		const spot = { layer: "title", left: 16, top: 24, width: 90, height: 20 }
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(layerRow("Card"))
			yield* page.mounted(Track, {
				_tag: "MeasuredSpots",
				spots: [],
				held: {
					frame: "card",
					width: 390,
					height: 844,
					inner: { width: 390, height: 844 },
					spots: [{ ...spot, wide: false, tall: false, slot: null }],
				},
			})
			yield* page.keydown(canvas, "Å", { shift: true, alt: true, code: "KeyA" })
			assert.strictEqual(styles("card")["display"], "block")
			assert.deepInclude(styles("title"), { position: "absolute", left: "16px", top: "24px" })
			yield* page.keydown(canvas, "A", { shift: true, code: "KeyA" })
			assert.deepInclude(styles("card"), {
				display: "flex",
				"padding-left": "16px",
				"padding-top": "24px",
			})
			assert.isUndefined(styles("title")["position"])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("makes a color token, and a picker puts it on a layer by its name", async () => {
		const { board, layer } = seeded()
		const tokens = () =>
			board.designs
				.edit("f", 0, [], person(BEA, 9))
				.tokens.map((token) => `${token.name}=${token.value}`)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("radio", { name: "Theme" }))
			// each add is a + at the end of its section's heading, named for those who cannot see it,
			// not a row of its own words under an empty section
			for (const [section, name] of [
				["Color tokens", "New color token"],
				["Spacing tokens", "New spacing token"],
				["Text styles", "New text style"],
			] as const) {
				yield* page
					.expect(
						Locator.inside(
							HtmlLocator.role("region", { name: section }),
							HtmlLocator.role("button", { name }),
						),
					)
					.toExist()
				yield* page.expect(Locator.text(name)).toBeAbsent()
			}
			yield* page.expect(HtmlLocator.label("Add a font")).toExist()
			yield* page.expect(Locator.text("Add a font")).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "New color token" }))
			yield* page.change(HtmlLocator.label("Token color-1"), "#ff8800")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(tokens(), ["color-1=#ff8800"])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.click(HtmlLocator.role("button", { name: "Pick background" }))
			yield* page.click(HtmlLocator.role("button", { name: "color-1" }))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(
			read(board).find((each) => each.id === "card")?.styles["background-color"],
			"var(--color-1)",
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("radio", { name: "Theme" }))
			yield* page.click(HtmlLocator.role("button", { name: "Actions for color-1" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Delete" }))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(tokens(), [])
	})

	it("keeps tokens by kind in the Theme tab, and one renamed is followed by what names it", async () => {
		const { board, layer } = seeded()
		const tokens = () =>
			board.designs
				.edit("f", 0, [], person(BEA, 9))
				.tokens.filter((token) => !token.deleted)
				.map((token) => `${token.name}=${token.value}`)
				.toSorted()
		board.designs.edit(
			"f",
			0,
			[
				{ id: "t1", _tag: "SetToken", token: "brand", value: "#ff8800" },
				{ id: "t2", _tag: "SetToken", token: "radius-card", value: "12px" },
				{ id: "t3", _tag: "SetToken", token: "accent", value: "var(--brand)" },
				{
					id: "t4",
					_tag: "SetStyle",
					layer: "card",
					prop: "background-color",
					value: "var(--brand)",
				},
				{
					id: "t5",
					_tag: "SetLayer",
					layer: "title",
					slot: "content",
					value: "Hello there",
					runs: [{ from: 0, to: 5, styles: { color: "var(--brand)" } }],
				},
				{ id: "t6", _tag: "SetToken", token: "big", value: "28px" },
				{
					id: "t7",
					_tag: "SetTextStyle",
					style: "title",
					value: {
						fontFamily: "Inter",
						fontSize: "var(--big)",
						fontWeight: "600",
						lineHeight: "1.2",
						letterSpacing: "0px",
					},
				},
				{ id: "t8", _tag: "SetLayer", layer: "title", slot: "textStyle", value: "title" },
			],
			person(BEA, 32),
		)
		const canvas = HtmlLocator.role("application")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.keydown(canvas, "™", { code: "Digit2", alt: true })
			yield* page.expect(HtmlLocator.role("complementary", { name: "Theme" })).toExist()
			// a kind is told by the name, and for one that tells none, by the value
			yield* page.expect(tokenField("Color", "Token brand")).toExist()
			yield* page.expect(tokenField("Color", "Token accent")).toExist()
			yield* page.expect(tokenField("Radius", "Token radius-card")).toHaveValue("12px")
			yield* page.click(HtmlLocator.role("button", { name: "New spacing token" }))
			yield* page.expect(tokenField("Spacing", "Token spacing-1")).toHaveValue("16px")
			yield* page.click(HtmlLocator.role("button", { name: "Actions for radius-card" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Duplicate" }))
			yield* page.expect(tokenField("Radius", "Token radius-card-1")).toHaveValue("12px")
			yield* page.change(HtmlLocator.label("Name of brand"), "--color-brand")
			yield* page.expect(tokenField("Color", "Token color-brand")).toHaveValue("#ff8800")
			yield* page.expect(HtmlLocator.label("Token brand", { exact: true })).toBeAbsent()
			// one no name and no value says the kind of is listed last, and named into a kind
			yield* page.change(
				Locator.inside(tokensOfKind("Other"), HtmlLocator.label("Name of big")),
				"text-big",
			)
			yield* page.expect(tokenField("Font size", "Token text-big")).toHaveValue("28px")
			// a name another has, or none could have, is said and not taken
			yield* page.change(HtmlLocator.label("Name of color-brand"), "accent")
			yield* page.expect(Locator.text("There is a token named accent already.")).toExist()
			yield* page.type(HtmlLocator.label("Find in the theme"), "radius")
			yield* page.expect(tokensOfKind("Radius")).toExist()
			yield* page.expect(tokensOfKind("Color")).toBeAbsent()
			yield* page.keydown(canvas, "¡", { code: "Digit1", alt: true })
			yield* page.expect(HtmlLocator.role("complementary", { name: "Pages and layers" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(tokens(), [
			"accent=var(--color-brand)",
			"color-brand=#ff8800",
			"radius-card-1=12px",
			"radius-card=12px",
			"spacing-1=16px",
			"text-big=28px",
		])
		const title = read(board).find((each) => each.id === "title")
		assert.deepStrictEqual(title?.runs, [
			{ from: 0, to: 5, styles: { color: "var(--color-brand)" } },
		])
		// its type is the style's still
		assert.deepStrictEqual(
			[title?.textStyle, title?.styles["font-size"]],
			["title", "var(--text-big)"],
		)
		assert.strictEqual(
			read(board).find((each) => each.id === "card")?.styles["background-color"],
			"var(--color-brand)",
		)
	})

	it("says what a token is for, and copies and pastes the theme as CSS", async () => {
		const { board, layer } = seeded()
		const tokens = () =>
			board.designs
				.edit("f", 0, [], person(BEA, 9))
				.tokens.map(({ name, value, description }) => [name, value, description])
		board.designs.edit(
			"f",
			0,
			[
				{ id: "t1", _tag: "SetToken", token: "color-brand", value: "#ff8800" },
				{ id: "t2", _tag: "SetToken", token: "spacing-4", value: "20px" },
			],
			person(BEA, 32),
		)
		const clipboard = {
			held: "",
			readText: () => Promise.resolve(clipboard.held),
		}
		vi.stubGlobal("navigator", { clipboard })
		const theme = HtmlLocator.role("button", { name: "Copy or paste the theme" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("radio", { name: "Theme" }))
			yield* page.click(HtmlLocator.role("button", { name: "Actions for color-brand" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Add a description" }))
			yield* page.change(HtmlLocator.label("Description of color-brand"), "Buttons and links")
			yield* page
				.expect(HtmlLocator.label("Description of color-brand"))
				.toHaveValue("Buttons and links")
			yield* page.click(theme)
			yield* page.click(HtmlLocator.role("menuitem", { name: "Paste theme" }))
			yield* page.expect(Locator.text("The clipboard holds no theme")).toExist()
			clipboard.held =
				"@theme { --color-brand: #0a7; --radius-card: 12px; /* Cards */ --logo: url(x) } @utility type-title { font-family: Inter; font-size: 28px; font-weight: 600; line-height: 1.2; letter-spacing: 0 }"
			yield* page.click(theme)
			yield* page.click(HtmlLocator.role("menuitem", { name: "Paste theme" }))
			yield* page
				.expect(
					Locator.text("Pasted 2 tokens and 1 text style. 1 left out: the theme can't hold it."),
				)
				.toExist()
			yield* page.expect(HtmlLocator.label("Token radius-card")).toHaveValue("12px")
			yield* page.expect(HtmlLocator.role("button", { name: "Delete text style title" })).toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide(layer),
			Effect.ensuring(Effect.sync(() => vi.unstubAllGlobals())),
			Effect.runPromise,
		)
		// one the theme doesn't have stays, and so does what is said of one it says nothing of
		assert.sameDeepMembers(tokens(), [
			["color-brand", "#0a7", "Buttons and links"],
			["spacing-4", "20px", undefined],
			["radius-card", "12px", "Cards"],
		])
	})

	it("leaves what a token was on everything that named it, once it is deleted", async () => {
		const { board, layer } = seeded()
		board.designs.edit(
			"f",
			0,
			[
				{ id: "t1", _tag: "SetToken", token: "brand", value: "#ff8800" },
				{ id: "t2", _tag: "SetToken", token: "accent", value: "var(--brand)" },
				{
					id: "t3",
					_tag: "SetStyle",
					layer: "card",
					prop: "background-color",
					value: "var(--brand)",
				},
			],
			person(BEA, 32),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("radio", { name: "Theme" }))
			yield* page.click(HtmlLocator.role("button", { name: "Actions for brand" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Delete" }))
			yield* page.expect(HtmlLocator.label("Token accent")).toHaveValue("#ff8800")
			yield* page.expect(HtmlLocator.label("Token brand")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(
			read(board).find((each) => each.id === "card")?.styles["background-color"],
			"#ff8800",
		)
	})

	it("makes two tokens when + is pressed again before the first is back", async () => {
		const { state, wait, letGo } = holding()
		const { board, layer } = seeded(wait)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("radio", { name: "Theme" }))
			state.on = true
			const add = HtmlLocator.role("button", { name: "New radius token" })
			yield* page.click(add)
			yield* page.click(add)
			yield* letGo
			yield* page.expect(HtmlLocator.label("Token radius-2")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.sameMembers(
			board.designs.edit("f", 0, [], person(BEA, 9)).tokens.map((token) => token.name),
			["radius-1", "radius-2"],
		)
	})

	it("puts a token on a field of its kind, shows it as a chip, and takes it off again", async () => {
		const { board, layer } = seeded()
		const styles = () => read(board).find((each) => each.id === "card")?.styles ?? {}
		board.designs.edit(
			"f",
			0,
			[
				{ id: "t1", _tag: "SetToken", token: "spacing-4", value: "20px" },
				{ id: "t2", _tag: "SetToken", token: "radius-card", value: "12px" },
				{ id: "t3", _tag: "SetStyle", layer: "card", prop: "display", value: "flex" },
				{ id: "t4", _tag: "SetStyle", layer: "card", prop: "row-gap", value: "8px" },
				{ id: "t5", _tag: "SetStyle", layer: "card", prop: "column-gap", value: "8px" },
			],
			person(BEA, 32),
		)
		const gap = HtmlLocator.role("button", { name: "Gap: spacing-4" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.click(HtmlLocator.role("button", { name: "Tokens for gap" }))
			// only those of the field's kind
			yield* page.expect(HtmlLocator.role("menuitem", { name: /radius-card/ })).toBeAbsent()
			yield* page.click(HtmlLocator.role("menuitem", { name: /spacing-4/ }))
			yield* page.expect(gap).toExist()
			yield* page.expect(HtmlLocator.label("Gap", { exact: true })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepInclude(styles(), {
			"row-gap": "var(--spacing-4)",
			"column-gap": "var(--spacing-4)",
		})
		assert.include(board.designs.html("f")[0]?.html ?? "", "var(--spacing-4)")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.keydown(gap, "Backspace")
			yield* page.expect(gap).toBeAbsent()
			yield* page.expect(HtmlLocator.label("Gap", { exact: true })).toHaveValue("20")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepInclude(styles(), { "row-gap": "20px", "column-gap": "20px" })
	})

	it("turns a color of what is picked into a token, everything picked that uses it naming it", async () => {
		const { board, layer } = seeded()
		const tokens = () =>
			board.designs
				.edit("f", 0, [], person(BEA, 9))
				.tokens.map((token) => `${token.name}=${token.value}`)
		board.designs.edit(
			"f",
			0,
			[{ id: "c1", _tag: "SetStyle", layer: "title", prop: "color", value: "#ffffff" }],
			person(BEA, 32),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.click(HtmlLocator.role("button", { name: "Turn selection color 1 into a token" }))
			yield* page
				.expect(HtmlLocator.role("button", { name: "Selection color 1: color-1" }))
				.toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Background: color-1" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(tokens(), ["color-1=#ffffff"])
		assert.strictEqual(
			read(board).find((each) => each.id === "card")?.styles["background-color"],
			"var(--color-1)",
		)
		assert.strictEqual(
			read(board).find((each) => each.id === "title")?.styles["color"],
			"var(--color-1)",
		)
	})

	it("makes a text style of a text's type, changes it in place, and every text using it follows", async () => {
		const { board, layer } = seeded()
		const title = () => read(board).find((each) => each.id === "title")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
			yield* page.click(HtmlLocator.role("button", { name: "Make a text style" }))
			// once it uses one, it is not offered again
			yield* page.expect(HtmlLocator.role("button", { name: "Make a text style" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual([title()?.textStyle, title()?.styles["font-size"]], ["text-1", "20px"])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("radio", { name: "Theme" }))
			// one changed in place restyles its texts
			yield* page.change(HtmlLocator.label("text-1 size"), "28px")
			yield* page.expect(HtmlLocator.label("text-1 size")).toHaveValue("28px")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(title()?.styles["font-size"], "28px")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
			yield* page.change(HtmlLocator.label("Text style"), "")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual([title()?.textStyle, title()?.styles["font-size"]], [null, "28px"])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("radio", { name: "Theme" }))
			yield* page.click(HtmlLocator.role("button", { name: "New text style" }))
			yield* page.expect(HtmlLocator.label("text-2 size")).toHaveValue("16px")
			yield* page.click(HtmlLocator.role("button", { name: "Delete text style text-1" }))
			yield* page.expect(HtmlLocator.label("text-1 size")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("carries the files of a family together, and shows what a text in it can do", async () => {
		const { board, layer } = seeded()
		for (const id of ["fnt-0", "fnt-1"]) {
			board.files.begin(
				{ id, name: `${id}.ttf`, kind: "font/ttf", size: 100, digest: "b".repeat(64) },
				`blob-${id}`,
				person(BEA, 30),
			)
			board.files.attach(id, "doc", "f", person(BEA, 31), `a-${id}`)
		}
		const brings = BringFonts.toLayer(
			Effect.succeed(({ from }) =>
				Effect.succeed(
					(from._tag === "Files" ? from.files : []).map(({ name }, nth) =>
						name.startsWith("Gone")
							? BroughtFont.Missed({ name, reason: "It couldn't be read." })
							: BroughtFont.Stored({
									name,
									file: `fnt-${nth}`,
									read: {
										family: "Brand",
										weight: nth === 0 ? "200 600" : "900",
										style: "normal",
										axes: [{ tag: "wdth", name: "Width", min: 75, start: 100, max: 125 }],
										features: [{ tag: "tnum", name: "" }],
									},
								}),
					),
				),
			),
		)
		const title = () => read(board).find((each) => each.id === "title")?.styles
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("radio", { name: "Theme" }))
			yield* page.change(HtmlLocator.label("Add a font"), {
				files: ["Brand.ttf", "Brand-Black.ttf", "Gone.ttf"].map(
					(name) => new globalThis.File(["ttf"], name, { type: "font/ttf" }),
				),
			})
			yield* page.expect(HtmlLocator.role("button", { name: "Stop carrying Brand" })).toExist()
			yield* page.expect(Locator.text("Gone.ttf: It couldn't be read.")).toExist()
			yield* page.click(HtmlLocator.role("radio", { name: "Design" }))
			yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
			yield* page.expect(HtmlLocator.role("slider", { name: "Width" })).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: /^Font: / }))
			yield* page.click(HtmlLocator.role("menuitem", { name: /^Brand/ }))
			yield* page.expect(HtmlLocator.role("slider", { name: "Width" })).toExist()
			yield* page.change(HtmlLocator.label("Weight", { exact: true }), "900")
			yield* page.click(HtmlLocator.role("button", { name: "Letter features" }))
			yield* page.click(HtmlLocator.role("switch", { name: "Digits of one width" }))
		}).pipe(Effect.scoped, Effect.provide([layer, brings]), Effect.runPromise)
		assert.deepInclude(title(), { "font-weight": "900", "font-feature-settings": '"tnum" 1' })
		assert.deepStrictEqual(
			board.designs
				.edit("f", 0, [], person(BEA, 40))
				.fonts[0]?.faces?.files.map((each) => [each.file, each.weight]),
			[
				["/api/files/fnt-0", "200 600"],
				["/api/files/fnt-1", "900"],
			],
		)
	})

	it("brings a font of Google's to the design and puts the text in it, as one edit", async () => {
		const { board, layer } = seeded()
		board.files.begin(
			{ id: "fnt", name: "lob.ttf", kind: "font/ttf", size: 100, digest: "b".repeat(64) },
			"blob-fnt",
			person(BEA, 30),
		)
		board.files.attach("fnt", "doc", "f", person(BEA, 31), "a-fnt")
		const google = GoogleFonts.toLayer(
			Effect.succeed(() => Effect.succeed(["Roboto", "Lobster Two"])),
		)
		const brings = BringFonts.toLayer(
			Effect.succeed(({ from }) =>
				Effect.succeed([
					from._tag === "Google"
						? BroughtFont.Stored({
								name: "lob.ttf",
								file: "fnt",
								read: {
									family: from.family,
									weight: "400",
									style: "normal",
									axes: [],
									features: [],
								},
							})
						: BroughtFont.Missed({ name: "It", reason: "Not from there." }),
				]),
			),
		)
		const title = () => read(board).find((each) => each.id === "title")?.styles["font-family"]
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
			yield* page.click(HtmlLocator.role("button", { name: /^Font: / }))
			yield* page.type(HtmlLocator.label("Find a font…"), "lob")
			yield* page.expect(HtmlLocator.role("menuitem", { name: /^Roboto/ })).toBeAbsent()
			yield* page.click(HtmlLocator.role("menuitem", { name: /^Lobster Two/ }))
			yield* page.expect(HtmlLocator.role("button", { name: "Font: Lobster Two" })).toExist()
			yield* page.press("z", { code: "KeyZ", meta: true })
		}).pipe(Effect.scoped, Effect.provide([layer, google, brings]), Effect.runPromise)
		assert.isUndefined(title())
		assert.deepStrictEqual(
			board.designs.edit("f", 0, [], person(BEA, 40)).fonts.filter((font) => !font.deleted),
			[],
		)
	})

	it("says what sharing a font of this computer means before it is brought in", async () => {
		const { layer } = seeded()
		const lists = ListComputerFonts.toLayer(
			Effect.succeed(() => Effect.succeed(ComputerFontsTold.Listed({ families: ["Avenir"] }))),
		)
		const asked: Array<string> = []
		const brings = BringFonts.toLayer(
			Effect.succeed(({ from }) =>
				Effect.sync(() => {
					asked.push(from._tag === "Computer" ? from.family : from._tag)
					return [BroughtFont.Missed({ name: "Avenir", reason: "It is in a collection." })]
				}),
			),
		)
		globalThis.queryLocalFonts = async () => []
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
			yield* page.click(HtmlLocator.role("button", { name: /^Font: / }))
			yield* page.click(HtmlLocator.role("menuitem", { name: /^Show fonts on this computer/ }))
			yield* page.click(HtmlLocator.role("menuitem", { name: /^Avenir/ }))
			yield* page
				.expect(HtmlLocator.role("dialog", { name: "Share Avenir with this design?" }))
				.toExist()
			assert.deepStrictEqual(asked, [])
			yield* page.click(HtmlLocator.role("button", { name: "Add the font" }))
			yield* page.expect(Locator.text("Avenir: It is in a collection.")).toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide([layer, lists, brings]),
			Effect.ensuring(
				Effect.sync(() => {
					globalThis.queryLocalFonts = undefined
				}),
			),
			Effect.runPromise,
		)
		assert.deepStrictEqual(asked, ["Avenir"])
	})

	it("presents a frame in the fonts the design carries", async () => {
		const { board, layer } = seeded()
		board.files.begin(
			{ id: "fnt", name: "Brand.woff2", kind: "font/woff2", size: 100, digest: "b".repeat(64) },
			"blob-fnt",
			person(BEA, 30),
		)
		board.files.attach("fnt", "doc", "f", person(BEA, 31), "a-fnt")
		board.designs.edit(
			"f",
			0,
			[{ id: "sf", _tag: "SetFont", family: "Brand", file: "/api/files/fnt" }],
			person(BEA, 32),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Present" }))
			// the frame's own document has its own fonts: the design's are loaded into it
			yield* page
				.expect(Locator.tag("iframe").pipe(Locator.and(Locator.attr("title", "Card"))))
				.toHaveAttribute(
					"srcdoc",
					/@font-face \{ font-family: "Brand"; src: url\("\/api\/files\/fnt"\); \}/u,
				)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("links a layer to another frame, marks its row, and presents it to be clicked", async () => {
		const { board, layer } = seeded()
		board.designs.edit(
			"f",
			0,
			[
				{
					id: "o-next",
					_tag: "AddLayer",
					layer: "next",
					kind: "frame",
					home: { page: FIRST_PAGE },
					place: "j",
					name: "Next",
				},
			],
			person(BEA, 30),
		)
		const title = () => read(board).find((each) => each.id === "title")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
			yield* page.change(HtmlLocator.label("Link to"), "next")
			yield* page.expect(HtmlLocator.role("img", { name: "Links to Next" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(title()?.link, "next")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.click(HtmlLocator.role("button", { name: "Present" }))
			// the presented frame says where its linked layer goes, to be followed on a click
			yield* page
				.expect(Locator.tag("iframe").pipe(Locator.and(Locator.attr("title", "Card"))))
				.toHaveAttribute("srcdoc", /data-link="next"/u)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			// its row says where it goes, after its name
			yield* page.click(HtmlLocator.role("button", { name: /^Hello there/u }))
			yield* page.change(HtmlLocator.label("Link to"), "")
			yield* page.expect(HtmlLocator.role("img", { name: "Links to Next" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(title()?.link, null)
	})

	it("follows the innermost linked layer under a click, and shows a pointer over linked layers", () => {
		assert.strictEqual(linkAt([linking(null), linking("inner"), linking("outer")]), "inner")
		assert.strictEqual(linkAt([linking(null), linking("")]), undefined)
		assert.include(presented("<div></div>"), "[data-link]{cursor:pointer}")
	})

	// SEEN in the walk at 390: a frame wider than the phone was squeezed, and its layers with it
	it("keeps a frame's width, scrolled across where it is wider than the screen, never squeezed", () => {
		const page = presented("<div></div>")
		assert.include(page, "body>*{flex-shrink:0}")
		// centered while it fits, from the start when it does not, so its left edge can be reached
		assert.include(page, "justify-content:safe center")
	})

	it("presents on the page's own color, with the file's tokens where the color names one", () => {
		assert.include(presented("<div></div>"), "body{background:#0b0b0c;")
		const colored = presented("<div></div>", "", { background: "#112233", tokens: [] })
		assert.include(colored, "body{background:#112233;")
		assert.notInclude(colored, "#0b0b0c")
		const named = presented("<div></div>", "", {
			background: "var(--paper)",
			tokens: [
				{ name: "paper", value: "#fafafa" },
				{ name: "ink", value: "#111111" },
			],
		})
		assert.include(
			named,
			":root{--paper:#fafafa;--ink:#111111}html,body{margin:0}body{background:var(--paper);",
		)
	})

	it("presents a frame on the color its page is painted", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.change(HtmlLocator.label("Page background"), "#112233")
			yield* page
				.expect(HtmlLocator.role("application", { name: "Canvas" }))
				.toHaveAttribute("data-background", "#112233")
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.click(HtmlLocator.role("button", { name: "Present" }))
			yield* page
				.expect(Locator.tag("iframe").pipe(Locator.and(Locator.attr("title", "Card"))))
				.toHaveAttribute("srcdoc", /body\{background:#112233;/u)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("presents the page's frames one at a time, and Escape ends it", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Present" }))
			const shown = HtmlLocator.role("dialog", { name: "Presenting Home screen" })
			yield* page.expect(shown).toExist()
			yield* page.expect(Locator.text("1 / 1")).toExist()
			// the frame is drawn from its HTML, defining the tokens, and runs no script
			yield* page
				.expect(Locator.tag("iframe").pipe(Locator.and(Locator.attr("title", "Card"))))
				.toHaveAttribute("sandbox", "allow-same-origin")
			yield* page.keydown(shown, "Escape")
			yield* page.expect(shown).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN in a browser: Escape in an inspector field did nothing. The half-typed value stayed, the
	// caret stayed in the field, and the tools' letters went on being letters there.
	it("gives a field's typing up on Escape: the inspector carries that, and the value is the layer's", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			// the page's own inspector, and a layer's
			yield* page.expectMount(LeaveOnEscape())
			yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
			yield* page.expectMount(LeaveOnEscape())
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		// what the field goes back to: the value it was drawn with, not what was typed over it
		assert.strictEqual(givenUp({ drawn: "8px", now: "24" }), "8px")
		assert.strictEqual(givenUp({ drawn: "", now: "24" }), "")
		// drawn with none said: left as it is
		assert.strictEqual(givenUp({ drawn: null, now: "24" }), "24")
	})

	// SEEN in a browser: X typed and Enter kept it, and the arrows then moved nothing. The field was
	// drawn anew with the value kept, and the caret was left on the page. Enter leaves the field for
	// the canvas, as Escape does, keeping what was typed; the panel's LeaveOnEscape carries both, and
	// a scene's host runs no mount, so what each key does is read here.
	it("leaves an inspector field for the canvas on Enter as on Escape, keeping what was typed", () => {
		const typed = { tagName: "INPUT", type: "text" }
		assert.strictEqual(leftBy(press("Enter"), typed), "kept")
		assert.strictEqual(leftBy(press("Enter"), { tagName: "INPUT", type: "number" }), "kept")
		assert.strictEqual(leftBy(press("Escape"), typed), "gaveUp")
		assert.strictEqual(leftBy(press("Escape"), { tagName: "SELECT" }), "gaveUp")
		// Tab is the browser's: it goes on to the next field
		assert.isNull(leftBy(press("Tab"), typed))
		// a new line in a textarea, a choice in a list, a file to choose: theirs
		assert.isNull(leftBy(press("Enter"), { tagName: "TEXTAREA" }))
		assert.isNull(leftBy(press("Enter"), { tagName: "SELECT" }))
		assert.isNull(leftBy(press("Enter"), { tagName: "INPUT", type: "file" }))
		// an Enter a field's own handler took (a color's hex, kept in place) stays the field's
		assert.isNull(leftBy(press("Enter", true), typed))
	})

	// A bookmark or a notice to a design that was erased: an empty canvas reads as an empty design.
	it("says there is no such design, in place of a canvas and its panels", async () => {
		const { layer } = world()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(Locator.text("There's no such design")).toExist()
			for (const name of ["Present", "Comments", "Copy HTML"]) {
				yield* page.expect(HtmlLocator.role("button", { name })).toBeAbsent()
			}
			yield* page.expect(HtmlLocator.role("complementary", { name: "Inspector" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("is named and archived from its own page", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "File" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Rename" }))
			yield* page.change(HtmlLocator.label("Name"), "Launch page")
			yield* page.expect(HtmlLocator.role("button", { name: "File" })).toExist()
			assert.strictEqual(board.docs.get("f")?.title, "Launch page")
			yield* page.click(HtmlLocator.role("button", { name: "File" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Archive" }))
			// an archived design is only looked at: its tools are gone, the page says why and
			// offers the way back
			yield* page.expect(HtmlLocator.role("toolbar", { name: "Tools" })).toBeAbsent()
			assert.strictEqual(board.docs.get("f")?.archived, true)
			yield* page.expect(Locator.text("This design is archived.")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Restore" }))
			yield* page.expect(HtmlLocator.role("button", { name: "File" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(board.docs.get("f")?.archived, false)
	})

	// SEEN on the live app: a click on the name did nothing, and Rename opened a field at the
	// header's far end, away from the name it renamed
	it("is renamed where its name stands, by a click on it or from File", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(inTrail(HtmlLocator.role("button", { name: "Home screen" })))
			yield* page.expect(inTrail(HtmlLocator.label("Name"))).toHaveValue("Home screen")
			yield* page.expect(inTrail(HtmlLocator.label("Name"))).toBeFocused()
			// Escape puts the name back
			yield* page.keydown(inTrail(HtmlLocator.label("Name")), "Escape")
			yield* page.expect(inTrail(HtmlLocator.label("Name"))).toBeAbsent()
			// File > Rename opens the same field, in the same place
			yield* page.click(HtmlLocator.role("button", { name: "File" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Rename" }))
			yield* page.expect(inTrail(HtmlLocator.label("Name"))).toBeFocused()
			yield* page.change(inTrail(HtmlLocator.label("Name")), "Launch page")
			yield* page.expect(inTrail(HtmlLocator.role("button", { name: "Launch page" }))).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(board.docs.get("f")?.title, "Launch page")
	})

	// A shape is a frame, but a bare one: with it selected a new shape goes beside it, not in it.
	it("adds a shape beside the shape selected, into the frame they are both in", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.click(HtmlLocator.role("button", { name: "Add ellipse" }))
			yield* page.click(HtmlLocator.role("button", { name: "Add ellipse" }))
			// the ellipse is selected now, as what was just added is
			yield* page.expect(HtmlLocator.role("button", { name: "Ellipse" })).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Add rectangle" }))
			yield* page.click(HtmlLocator.role("button", { name: "Add rectangle" }))
			yield* page.expect(HtmlLocator.role("button", { name: "Rectangle" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const layers = read(board)
		const ellipse = layers.find((each) => each.name === "Ellipse")
		const rectangle = layers.find((each) => each.name === "Rectangle")
		assert.strictEqual(ellipse?.parent, "card")
		assert.strictEqual(rectangle?.parent, "card")
	})

	it("puts a layer added by its tool where the person means, by what is picked and what is under the pointer", () => {
		const screen = held("screen", "frame", null)
		const other = held("other", "frame", null)
		const shape = held("shape", "frame", "screen", { width: "120px" })
		const words = held("words", "text", "screen")
		const all = [screen, other, shape, words]
		const byId = new Map(all.map((each) => [each.id, each]))
		// what is picked, what the pointer is over (the stage says the frame), where it goes;
		// undefined: on empty canvas, in a frame of its own
		const rows: ReadonlyArray<readonly [string | null, string | null, string | undefined]> = [
			[null, null, undefined],
			[null, "screen", "screen"],
			[null, "other", "other"],
			// over a bare shape: beside it, in the frame it is in
			[null, "shape", "screen"],
			// what is picked decides first: it was chosen
			["screen", null, "screen"],
			["screen", "other", "screen"],
			["words", null, "screen"],
			["shape", "other", "screen"],
		]
		for (const [picked, over, home] of rows) {
			assert.strictEqual(
				homeFor(all, picked === null ? undefined : byId.get(picked), over),
				home,
				`${picked} ${over}`,
			)
		}
	})

	// SEEN in the bug bash: a text double-clicked to mend a word opened with all its words picked,
	// and the first key typed took the place of every one
	it("opens a text double-clicked with its caret where it was clicked", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.mounted(Track, { _tag: "OpenedText", layer: "title", at: { x: 120, y: 80 } })
			yield* page.expectMount(TypeWords({ layer: "title", at: { x: 120, y: 80 } }))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("lets no key on the canvas act while a text is open for writing, every binding without ⌘ checked", async () => {
		const { board, layer } = seeded()
		const before = JSON.stringify(read(board))
		// every binding pressed without ⌘ or ctrl, a key added later too: as the keyboard sends it
		const pressable = DESIGN_KEYS.flatMap(({ keys }) => {
			const parts = keys.split("+")
			const key = parts.at(-1) ?? ""
			if (parts.includes("mod")) {
				return []
			}
			const code =
				KEY_CODES.get(key) ??
				(/^[a-z]$/u.test(key)
					? `Key${key.toUpperCase()}`
					: /^\d$/u.test(key)
						? `Digit${key}`
						: undefined)
			return code === undefined
				? []
				: [
						{
							keys,
							// a named key is sent as its code says it: Backspace, ArrowLeft
							key: key.length === 1 ? key : code,
							code,
							shift: parts.includes("shift"),
							alt: parts.includes("alt"),
						},
					]
		})
		assert.isAbove(pressable.length, 20)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			const canvas = HtmlLocator.role("application", { name: "Canvas" })
			yield* page.mounted(Track, { _tag: "OpenedText", layer: "title" })
			yield* page.expectMount(TypeWords({ layer: "title", at: null }))
			for (const each of pressable) {
				const { key, code, shift, alt } = each
				// the stage tells of its own Enter and Tab: a button over the canvas has them too
				yield* key === "Enter" || key === "Tab"
					? page.mounted(Track, { _tag: "PressedStageKey", key, code, shift, alt, mod: false })
					: page.keydown(canvas, key, { code, shift, alt })
			}
			// the tools' letters are the page's too, heard wherever focus is but a field
			for (const { key } of TOOL_KEYS) {
				yield* page.press(key)
			}
			// still open for writing: no key closed it or picked another layer
			yield* page.expectMount(TypeWords({ layer: "title", at: null }))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(JSON.stringify(read(board)), before)
	})

	// SEEN in a browser: a text emptied of its words stayed on the page as a layer nobody could see,
	// holding the lone line break an empty field reports.
	it("takes a text away when its words are all taken out, and one undo brings it back", async () => {
		const { board, layer } = seeded()
		const title = () => read(board).find((each) => each.id === "title")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.mounted(Track, { _tag: "OpenedText", layer: "title" })
			// what an emptied field says it holds
			yield* page.mounted(TypeWords, { _tag: "ClosedText", layer: "title", content: "\n" })
			// gone from the page, as a deleted layer is
			assert.isUndefined(title())
			yield* page.expect(HtmlLocator.role("button", { name: "Hello there" })).toBeAbsent()
			// back with its words: the layer was taken away, not blanked
			yield* page.press("z", { meta: true })
			assert.strictEqual(title()?.content, "Hello there")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("adds a frame in a frame that hugs what it holds, with no height of its own", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.press("f")
			yield* page.press("f")
			yield* page.expect(layerRow("Frame")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const made = read(board).find((each) => each.kind === "frame" && each.parent === "card")
		assert.strictEqual(made?.styles["display"], "flex")
		assert.isUndefined(made?.styles["min-height"])
		assert.isUndefined(made?.styles["height"])
	})

	it("opens a text just added to be written in, so the first words typed are its own", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
			// the text tool is taken in hand, then pressed again to add it at once
			yield* page.press("t")
			yield* page.press("t")
			const fresh =
				read(board).find((each) => each.kind === "text" && each.id !== "title")?.id ?? ""
			// the new text is the one being typed in: its words come back when it is left
			yield* page.mounted(TypeWords, { _tag: "ClosedText", layer: fresh, content: "Welcome" })
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const made = read(board).filter(
			(each) => !each.deleted && each.kind === "text" && each.id !== "title",
		)
		assert.strictEqual(made.length, 1)
		assert.strictEqual(made[0]?.content, "Welcome")
	})

	// SEEN in a browser: words typed in a text and closed went back to the old ones until the board
	// answered, then the typed ones came: for a moment the edit looked lost
	describe("a text's words closed while the board's answer is held back", () => {
		it("draws the words typed from the moment the text is closed", async () => {
			const { state, wait, letGo } = holding()
			const { board, layer } = seeded(wait)
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(File, {})
				yield* page.mounted(Track, { _tag: "OpenedText", layer: "title" })
				state.on = true
				yield* page.mounted(TypeWords, { _tag: "ClosedText", layer: "title", content: "Goodbye" })
				// the board has not taken them yet; the canvas draws them all the same
				assert.strictEqual(read(board).find((each) => each.id === "title")?.content, "Hello there")
				yield* page.expect(canvasText("Goodbye")).toExist()
				yield* page.expect(canvasText("Hello there")).toBeAbsent()
				yield* letGo
				yield* TestHost.settle
				yield* page.expect(canvasText("Goodbye")).toExist()
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
			assert.strictEqual(read(board).find((each) => each.id === "title")?.content, "Goodbye")
		})

		it("goes back to the board's words when the board refuses them, and says so", async () => {
			const { state, wait, letGo } = holding()
			const { board, layer } = seeded(wait)
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(File, {})
				yield* page.mounted(Track, { _tag: "OpenedText", layer: "title" })
				state.on = true
				yield* page.mounted(TypeWords, { _tag: "ClosedText", layer: "title", content: "Goodbye" })
				yield* page.expect(canvasText("Goodbye")).toExist()
				// someone archives the design meanwhile: the board takes no change to it
				board.docs.edit("f", "archived", false, true, person(BEA, 20), "gone")
				yield* letGo
				yield* TestHost.settle
				yield* page.expect(canvasText("Hello there")).toExist()
				yield* page.expect(canvasText("Goodbye")).toBeAbsent()
				yield* page.expect(HtmlLocator.role("alert")).toExist()
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
			assert.strictEqual(read(board).find((each) => each.id === "title")?.content, "Hello there")
		})
	})

	// SEEN in a browser: words typed in a text, and the page left with the caret still in it (a
	// link in the sidebar, Back, a reload): the text read as before, and nothing had been sent
	describe("a text's words typed and paused on, the text never closed", () => {
		it("keeps the words once the typing pauses, and the text stays open on what it drew", async () => {
			const { board, layer } = seeded()
			const title = () => read(board).find((each) => each.id === "title")?.content
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(File, {})
				yield* page.mounted(Track, { _tag: "OpenedText", layer: "title" })
				yield* page.mounted(TypeWords, { _tag: "TypedText", layer: "title", content: "Leaving" })
				yield* page.mounted(TypeWords, {
					_tag: "TypedText",
					layer: "title",
					content: "Leaving words",
				})
				yield* TestHost.settle
				// still typing: nothing kept yet
				assert.strictEqual(title(), "Hello there")
				yield* TestClock.adjust("1 second")
				yield* TestHost.settle
				assert.strictEqual(title(), "Leaving words")
				// still open, and drawn as it was opened: the board's answer puts back no words or caret
				yield* page.expectMount(TypeWords({ layer: "title", at: null }))
				yield* page.expect(canvasText("Hello there")).toExist()
			}).pipe(
				Effect.scoped,
				Effect.provide(Layer.merge(layer, TestClock.layer())),
				Effect.runPromise,
			)
			assert.strictEqual(title(), "Leaving words")
		})

		it("draws the words picked in their own color, keeps it, and says the text's are mixed", async () => {
			const { board, layer } = seeded()
			const title = () => read(board).find((each) => each.id === "title")
			const blue = [{ from: 6, to: 11, styles: { color: "#0000ff" } }]
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(File, {})
				yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
				yield* page.mounted(Track, { _tag: "OpenedText", layer: "title" })
				yield* page.mounted(TypeWords, { _tag: "PickedPart", layer: "title", from: 6, to: 11 })
				yield* page.change(HtmlLocator.label("Color"), { value: "#0000ff" })
				yield* page.mounted(TypeWords, { _tag: "MarkedPart", layer: "title", mark: "italic" })
				yield* page.mounted(TypeWords, { _tag: "MarkedPart", layer: "title", mark: "italic" })
				// nothing is set on the whole text, and nothing is sent until the typing pauses
				assert.isUndefined(title()?.runs)
				yield* TestClock.adjust("1 second")
				yield* TestHost.settle
				assert.strictEqual(title()?.styles["color"], "red")
				assert.strictEqual(title()?.runs?.at(0)?.styles["color"], "#0000ff")
				yield* page.mounted(TypeWords, {
					_tag: "ClosedText",
					layer: "title",
					content: "Hello there",
					runs: blue,
				})
				yield* TestHost.settle
				assert.deepStrictEqual(title()?.runs, blue)
				yield* page.expect(canvasText("there")).toExist()
				yield* page
					.expect(
						HtmlLocator.label("Color").pipe(Locator.and(Locator.attr("placeholder", "Mixed"))),
					)
					.toExist()
			}).pipe(
				Effect.scoped,
				Effect.provide(Layer.merge(layer, TestClock.layer())),
				Effect.runPromise,
			)
		})

		it("turns the color of the words picked into a token on those words alone", async () => {
			const { board, layer } = seeded()
			const title = () => read(board).find((each) => each.id === "title")
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(File, {})
				yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
				yield* page.mounted(Track, { _tag: "OpenedText", layer: "title" })
				yield* page.mounted(TypeWords, { _tag: "PickedPart", layer: "title", from: 6, to: 11 })
				yield* page.click(HtmlLocator.role("button", { name: "Pick color" }))
				yield* page.click(HtmlLocator.role("button", { name: "Turn into a token" }))
				yield* TestClock.adjust("1 second")
				yield* TestHost.settle
				yield* page.expect(HtmlLocator.role("button", { name: "Color: color-1" })).toExist()
			}).pipe(
				Effect.scoped,
				Effect.provide(Layer.merge(layer, TestClock.layer())),
				Effect.runPromise,
			)
			assert.strictEqual(title()?.styles["color"], "red")
			assert.deepStrictEqual(title()?.runs, [
				{ from: 6, to: 11, styles: { color: "var(--color-1)" } },
			])
		})

		it("undoes how a word was drawn, closed with nothing else changed", async () => {
			const { board, layer } = seeded()
			const runs = () => read(board).find((each) => each.id === "title")?.runs
			const bold = [{ from: 6, to: 11, styles: { "font-weight": "700" } }]
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(File, {})
				yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
				yield* page.mounted(Track, { _tag: "OpenedText", layer: "title" })
				yield* page.mounted(TypeWords, {
					_tag: "ClosedText",
					layer: "title",
					content: "Hello there",
					runs: bold,
				})
				yield* TestHost.settle
				assert.deepStrictEqual(runs(), bold)
				yield* page.press("z", { code: "KeyZ", meta: true })
				assert.isUndefined(runs())
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		})

		// SEEN in review: a phone that hides the tab may discard it before the pause ends
		it("keeps the words at once when the page hides, before the pause", async () => {
			const { board, layer } = seeded()
			const title = () => read(board).find((each) => each.id === "title")?.content
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(File, {})
				yield* page.mounted(Track, { _tag: "OpenedText", layer: "title" })
				yield* page.mounted(TypeWords, { _tag: "TypedText", layer: "title", content: "Hidden" })
				assert.strictEqual(title(), "Hello there")
				yield* TestHost.setVisible(false)
				yield* TestHost.settle
				assert.strictEqual(title(), "Hidden")
			}).pipe(
				Effect.scoped,
				Effect.provide(Layer.merge(layer, TestClock.layer())),
				Effect.runPromise,
			)
		})

		it("sends nothing more when the text is closed on the words a pause kept", async () => {
			// each call to edit the design, reads among them
			const calls = { count: 0 }
			const { board, layer } = seeded(Effect.sync(() => void calls.count++))
			const lines = () => canvasLines(board)
			const before = lines()
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(File, {})
				yield* page.mounted(Track, { _tag: "OpenedText", layer: "title" })
				yield* page.mounted(TypeWords, {
					_tag: "TypedText",
					layer: "title",
					content: "Leaving words",
				})
				yield* TestClock.adjust("1 second")
				yield* TestHost.settle
				assert.strictEqual(lines(), before + 1)
				const sent = calls.count
				yield* page.mounted(TypeWords, {
					_tag: "ClosedText",
					layer: "title",
					content: "Leaving words",
				})
				yield* TestHost.settle
				assert.strictEqual(calls.count, sent)
				assert.strictEqual(lines(), before + 1)
				yield* page.expect(canvasText("Leaving words")).toExist()
			}).pipe(
				Effect.scoped,
				Effect.provide(Layer.merge(layer, TestClock.layer())),
				Effect.runPromise,
			)
			assert.strictEqual(read(board).find((each) => each.id === "title")?.content, "Leaving words")
		})

		it("sends nothing more when closed while the pause's words are on their way", async () => {
			const { state, wait, letGo } = holding()
			// each call to edit the design, reads among them
			const calls = { count: 0 }
			const { board, layer } = seeded(
				Effect.andThen(
					Effect.sync(() => void calls.count++),
					wait,
				),
			)
			const lines = () => canvasLines(board)
			const before = lines()
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(File, {})
				yield* page.mounted(Track, { _tag: "OpenedText", layer: "title" })
				state.on = true
				yield* page.mounted(TypeWords, {
					_tag: "TypedText",
					layer: "title",
					content: "Leaving words",
				})
				yield* TestClock.adjust("1 second")
				yield* TestHost.settle
				// the pause's words are on their way: the board has not taken them yet
				assert.strictEqual(lines(), before)
				const sent = calls.count
				yield* page.mounted(TypeWords, {
					_tag: "ClosedText",
					layer: "title",
					content: "Leaving words",
				})
				yield* TestHost.settle
				// drawn ahead of the board's answer, and not sent twice
				assert.strictEqual(calls.count, sent)
				yield* page.expect(canvasText("Leaving words")).toExist()
				yield* letGo
				yield* TestHost.settle
				assert.strictEqual(lines(), before + 1)
				yield* page.expect(canvasText("Leaving words")).toExist()
			}).pipe(
				Effect.scoped,
				Effect.provide(Layer.merge(layer, TestClock.layer())),
				Effect.runPromise,
			)
			assert.strictEqual(read(board).find((each) => each.id === "title")?.content, "Leaving words")
		})
	})

	// while the board has not made a text just added, what is typed is held for it: none of the
	// letters picks a tool, and the text opens with them in it
	describe("a text added while the board's answer is held back", () => {
		it("keeps the letters typed meanwhile and opens the text with them", async () => {
			const { state, wait, letGo } = holding()
			const { board, layer } = seeded(wait)
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(File, {})
				yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
				state.on = true
				// the text tool is taken in hand, then pressed again to add it at once
				yield* page.press("t")
				yield* page.press("t")
				// the canvas keeps them and says each (WordsAhead.test.ts)
				for (const key of "front") {
					yield* page.mounted(Track, { _tag: "HeldKey", key })
				}
				yield* TestHost.settle
				assert.deepStrictEqual(others(board), [])
				yield* letGo
				yield* TestHost.settle
				const fresh = others(board).find((each) => each.kind === "text")?.id ?? ""
				yield* page.expectMount(TypeWords({ layer: fresh, at: null }))
				yield* page.mounted(TypeWords, { _tag: "ClosedText", layer: fresh, content: "front" })
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
			// one text, with the words typed, and nothing a tool's letter would have made
			assert.deepStrictEqual(
				others(board).map((each) => [each.kind, each.content]),
				[["text", "front"]],
			)
		})

		it("ends the words by Escape while it waits, and keeps them: the text is made with them, not opened", async () => {
			const { state, wait, letGo } = holding()
			const { board, layer } = seeded(wait)
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(File, {})
				yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
				state.on = true
				// the text tool is taken in hand, then pressed again to add it at once
				yield* page.press("t")
				yield* page.press("t")
				yield* page.mounted(Track, { _tag: "HeldKey", key: "q" })
				yield* page.mounted(Track, { _tag: "HeldKey", key: "Escape" })
				yield* letGo
				yield* TestHost.settle
				const fresh = others(board).find((each) => each.kind === "text")?.id ?? ""
				// it takes the words and closes at once: it says what it holds
				yield* page.expectMount(TypeWords({ layer: fresh, at: null }))
				yield* page.mounted(TypeWords, { _tag: "ClosedText", layer: fresh, content: "q" })
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
			assert.deepStrictEqual(
				others(board).map((each) => [each.kind, each.content]),
				[["text", "q"]],
			)
		})

		// SEEN on a slowed page: the text is drawn, typed in and left before the board has answered
		for (const [name, paused] of [
			["closed", false],
			["paused on, the text never closed", true],
		] as const) {
			it(`keeps the words typed in it and ${name} before the board has made it`, async () => {
				const { state, wait, letGo } = holding()
				const { board, layer } = seeded(wait)
				await Effect.gen(function* () {
					const page = yield* HtmlPlay.make(File, {})
					yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
					state.on = true
					yield* page.press("t")
					yield* page.press("t")
					yield* TestHost.settle
					const open = page.root.query(Locator.attr("contenteditable"))
					const fresh = open?._tag === "Element" ? (open.attrs["data-layer"] ?? "") : ""
					assert.notStrictEqual(fresh, "")
					yield* page.mounted(TypeWords, { _tag: "TypedText", layer: fresh, content: "early" })
					if (paused) {
						yield* TestClock.adjust("1 second")
					} else {
						yield* page.mounted(TypeWords, { _tag: "ClosedText", layer: fresh, content: "early" })
					}
					yield* letGo
					yield* TestHost.settle
				}).pipe(
					Effect.scoped,
					Effect.provide(Layer.merge(layer, TestClock.layer())),
					Effect.runPromise,
				)
				assert.deepStrictEqual(
					others(board).map((each) => [each.kind, each.content]),
					[["text", "early"]],
				)
			})
		}

		it("says so when the board refuses the text, and drops what was typed for it", async () => {
			const { state, wait, letGo } = holding()
			const { board, layer } = seeded(wait)
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(File, {})
				yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
				state.on = true
				// the text tool is taken in hand, then pressed again to add it at once
				yield* page.press("t")
				yield* page.press("t")
				yield* page.mounted(Track, { _tag: "HeldKey", key: "h" })
				yield* page.mounted(Track, { _tag: "HeldKey", key: "i" })
				// someone archives the design meanwhile: the board takes no change to it
				board.docs.edit("f", "archived", false, true, person(BEA, 20), "gone")
				yield* letGo
				yield* TestHost.settle
				yield* page
					.expect(Locator.text("What was typed for it was not kept.", { exact: false }))
					.toExist()
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
			assert.deepStrictEqual(others(board), [])
		})
	})

	it("says so, and gives the keys back, when a text is put down before the design is read", async () => {
		const { state, wait, letGo } = holding()
		const { board, layer } = seeded(wait)
		state.on = true
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			const drew = {
				_tag: "Drew",
				box: { x: 40, y: 40, width: 0, height: 0 },
				over: null,
			} as const
			yield* page.press("t")
			yield* page.mounted(Track, drew)
			yield* page.expect(Locator.attr("data-refused", "1")).toExist()
			yield* page.expect(Locator.text("This design is still opening.", { exact: false })).toExist()
			// the tool is still in hand: the same click works once it is read
			yield* letGo
			yield* TestHost.settle
			yield* page.mounted(Track, drew)
			yield* TestHost.settle
			yield* page.expect(Locator.attr("data-refused", "1")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.include(
			others(board).map((each) => each.kind),
			"text",
		)
	})

	for (const [left, last] of [
		["left", []],
		["ended by Escape, then left,", ["Escape"]],
	] as const) {
		it(`keeps the words typed for a text ${left} for another before it was open`, async () => {
			const { state, wait, letGo } = holding()
			const { board, layer } = seeded(wait)
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(File, {})
				yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
				state.on = true
				yield* page.press("t")
				yield* page.press("t")
				for (const key of ["f", "i", "r", "s", "t", ...last]) {
					yield* page.mounted(Track, { _tag: "HeldKey", key })
				}
				yield* page.mounted(Track, { _tag: "OpenedText", layer: "title" })
				yield* page.mounted(TypeWords, { _tag: "ClosedText", layer: "title", content: "second" })
				yield* letGo
				yield* TestHost.settle
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
			assert.deepStrictEqual(
				others(board).map((each) => each.content),
				["first"],
			)
			assert.strictEqual(read(board).find((each) => each.id === "title")?.content, "second")
		})
	}

	// SEEN in a browser: the words went in a second request while the one that makes the text was on
	// its way. The board took the second first, and refused it: there was no such text yet
	it("keeps the words of a text whose add reaches the board after them", async () => {
		const first = Deferred.makeUnsafe<void>()
		let held: "no" | "next" | "done" = "no"
		const { board, layer } = seeded(
			Effect.suspend(() => {
				if (held !== "next") {
					return Effect.void
				}
				held = "done"
				return Deferred.await(first)
			}),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
			held = "next"
			yield* page.press("t")
			yield* page.press("t")
			yield* TestHost.settle
			const open = page.root.query(Locator.attr("contenteditable"))
			const fresh = open?._tag === "Element" ? (open.attrs["data-layer"] ?? "") : ""
			yield* page.mounted(TypeWords, { _tag: "TypedText", layer: fresh, content: "early" })
			yield* page.mounted(TypeWords, { _tag: "ClosedText", layer: fresh, content: "early" })
			yield* TestHost.settle
			yield* Deferred.succeed(first, undefined)
			yield* TestHost.settle
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(
			others(board).map((each) => [each.kind, each.content]),
			[["text", "early"]],
		)
	})

	// SEEN building a page: with the text tool in hand a click near the edge of the card picked went to
	// the edge's handle. No text was added, and the words typed next were taken for tools' letters
	it("has no handles on the layer picked while a tool is in hand, and has them back after", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.mounted(Track, {
				_tag: "Measured",
				box: { x: 0, y: 0, width: 320, height: 200 },
				lie: { width: 320, height: 200, turn: 0 },
			})
			const edge = Locator.attr("data-handle", "bottom")
			yield* page.expect(edge).toExist()
			for (const letter of ["t", "f", "r", "o", "p", "h", "c"]) {
				yield* page.press(letter)
				yield* page.expect(edge).toBeAbsent()
				yield* page.press("v")
				yield* page.expect(edge).toExist()
			}
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("goes on saying what went wrong when an earlier change's answer comes after it", async () => {
		const { state, wait, letGo } = holding()
		const { board, layer } = seeded(wait)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.mounted(Track, { _tag: "OpenedText", layer: "title" })
			state.on = true
			yield* page.mounted(TypeWords, { _tag: "ClosedText", layer: "title", content: "Goodbye" })
			yield* page.mounted(Track, { _tag: "PastedPictures", pictures: [] })
			yield* page.expect(HtmlLocator.role("alert")).toExist()
			yield* letGo
			yield* TestHost.settle
			yield* page.expect(HtmlLocator.role("alert")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(read(board).find((each) => each.id === "title")?.content, "Goodbye")
	})

	// SEEN in a browser: on a new design, Add frame and then at once Add text or Add rectangle,
	// before the board's answer to the frame was read, made three frames all named "Frame 1"
	describe("an add pressed while the board's answer to a frame just added is held back", () => {
		for (const [label, kind] of [
			["Add text", "text"],
			["Add rectangle", "frame"],
		] as const) {
			it(`puts what ${label} makes in the frame on its way, as it does once the frame is read`, async () => {
				const { state, wait, letGo } = holding()
				const { board, layer } = emptyDesign(wait)
				await Effect.gen(function* () {
					const page = yield* HtmlPlay.make(File, {})
					yield* page.expect(HtmlLocator.role("button", { name: "Page 1" })).toExist()
					state.on = true
					yield* page.click(HtmlLocator.role("button", { name: "Add frame" }))
					yield* page.click(HtmlLocator.role("button", { name: "Add frame" }))
					yield* page.click(HtmlLocator.role("button", { name: label }))
					// a tool is taken in hand, then pressed again to add it at once
					yield* page.click(HtmlLocator.role("button", { name: label }))
					assert.deepStrictEqual(read(board), [])
					// SEEN: nothing showed until the board answered. It is drawn at once
					yield* page.expect(HtmlLocator.role("button", { name: "Frame 1" })).toExist()
					yield* letGo
					yield* TestHost.settle
					yield* page.expect(HtmlLocator.role("button", { name: "Frame 1" })).toExist()
				}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
				assert.deepStrictEqual(framesHolding(board), [["Frame 1", [kind]]])
			})
		}

		it("counts a frame on its way: the next frame on the page is Frame 2", async () => {
			const { state, wait, letGo } = holding()
			const { board, layer } = emptyDesign(wait)
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(File, {})
				yield* page.expect(HtmlLocator.role("button", { name: "Page 1" })).toExist()
				state.on = true
				yield* page.click(HtmlLocator.role("button", { name: "Add frame" }))
				yield* page.click(HtmlLocator.role("button", { name: "Add frame" }))
				// nothing picked: the next frame is one more on the page
				yield* page.keydown(HtmlLocator.role("application", { name: "Canvas" }), "Escape", {
					code: "Escape",
				})
				yield* page.click(HtmlLocator.role("button", { name: "Add frame" }))
				yield* page.click(HtmlLocator.role("button", { name: "Add frame" }))
				yield* letGo
				yield* TestHost.settle
				yield* page.expect(HtmlLocator.role("button", { name: "Frame 2" })).toExist()
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
			assert.deepStrictEqual(framesHolding(board), [
				["Frame 1", []],
				["Frame 2", []],
			])
		})

		// a frame added with a frame picked goes in it, as it does once the first is read
		it("puts a second frame pressed at once in the first, as it does once the first is read", async () => {
			const { state, wait, letGo } = holding()
			const { board, layer } = emptyDesign(wait)
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(File, {})
				yield* page.expect(HtmlLocator.role("button", { name: "Page 1" })).toExist()
				state.on = true
				yield* page.click(HtmlLocator.role("button", { name: "Add frame" }))
				yield* page.click(HtmlLocator.role("button", { name: "Add frame" }))
				yield* page.click(HtmlLocator.role("button", { name: "Add frame" }))
				yield* page.click(HtmlLocator.role("button", { name: "Add frame" }))
				yield* letGo
				yield* TestHost.settle
				yield* page.expect(HtmlLocator.role("button", { name: "Frame 1" })).toExist()
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
			assert.deepStrictEqual(framesHolding(board), [["Frame 1", ["frame"]]])
		})

		// two people on one design add at the same point of it: each page names its frame anew,
		// so the board takes both and refuses neither as already there
		it("makes both frames when two pages add one at the same point of the design", async () => {
			const { state, wait, letGo } = holding()
			const { board, layer } = emptyDesign(wait)
			await Effect.gen(function* () {
				const one = yield* HtmlPlay.make(File, {})
				const two = yield* HtmlPlay.make(File, {})
				yield* one.expect(HtmlLocator.role("button", { name: "Page 1" })).toExist()
				yield* two.expect(HtmlLocator.role("button", { name: "Page 1" })).toExist()
				state.on = true
				yield* one.click(HtmlLocator.role("button", { name: "Add frame" }))
				yield* one.click(HtmlLocator.role("button", { name: "Add frame" }))
				yield* two.click(HtmlLocator.role("button", { name: "Add frame" }))
				yield* two.click(HtmlLocator.role("button", { name: "Add frame" }))
				yield* letGo
				yield* TestHost.settle
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
			const frames = read(board).filter((each) => !each.deleted && each.parent === null)
			assert.deepStrictEqual(
				frames.map((each) => each.kind),
				["frame", "frame"],
			)
			assert.notStrictEqual(frames[0]?.id, frames[1]?.id)
		})

		it("names a new frame by a number no frame on the page has", () => {
			assert.strictEqual(frameName([]), "Frame 1")
			assert.strictEqual(frameName([{ name: "Card" }]), "Frame 2")
			// Frame 1 was taken away: the one left keeps its number, and the next does not repeat it
			assert.strictEqual(frameName([{ name: "Frame 2" }]), "Frame 3")
			assert.strictEqual(frameName([{ name: "Frame 3" }, { name: "Frame 2" }]), "Frame 4")
		})

		it("names the frame made around a shape Frame, then Frame 2 and on, the first free", () => {
			assert.strictEqual(wrapperName([]), "Frame")
			assert.strictEqual(wrapperName([{ name: "Rectangle" }]), "Frame")
			assert.strictEqual(wrapperName([{ name: "Frame" }]), "Frame 2")
			assert.strictEqual(wrapperName([{ name: "Frame" }, { name: "Frame 2" }]), "Frame 3")
			// Frame was taken away: it is the one free again
			assert.strictEqual(wrapperName([{ name: "Frame 2" }]), "Frame")
		})
	})

	it("makes a text, a rectangle or an ellipse on empty canvas in a frame of its own, and shows their tools with nothing picked", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(Locator.text("Hello there")).toExist()
			for (const label of ["Add text", "Add rectangle", "Add ellipse"]) {
				yield* page.expect(HtmlLocator.role("button", { name: label })).toExist()
			}
			// the text tool is taken in hand, then pressed again to add it at once
			yield* page.press("t")
			yield* page.press("t")
			yield* page.expect(HtmlLocator.label("Words")).toHaveValue("Text")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const live = read(board).filter((each) => !each.deleted)
		const made = live.find((each) => each.kind === "text" && each.content === "Text")
		const around = live.find((each) => each.id === made?.parent)
		assert.strictEqual(around?.parent, null)
		assert.strictEqual(around?.kind, "frame")
		assert.strictEqual(around?.styles["width"], "fit-content")
		// SEEN: a rectangle drawn on empty canvas made a frame and a rectangle both named Rectangle
		assert.strictEqual(around?.name, "Frame")
		assert.notStrictEqual(made?.name, around?.name)
	})

	it("says which frame a new layer goes in", () => {
		const screen = held("screen", "frame", null)
		const stack = held("stack", "frame", "screen", { display: "flex" })
		const shape = held("shape", "frame", "screen", { width: "120px" })
		const group = held("group", "frame", "screen")
		const inGroup = held("in", "text", "group")
		const words = held("words", "text", "screen")
		const all = [screen, stack, shape, group, inGroup, words]
		assert.strictEqual(holderFor(all, undefined), undefined)
		// a frame on the page, one that lays out, one with something in it: inside it
		assert.strictEqual(holderFor(all, screen), "screen")
		assert.strictEqual(holderFor(all, stack), "stack")
		assert.strictEqual(holderFor(all, group), "group")
		// a bare shape, a text: beside it
		assert.strictEqual(holderFor(all, shape), "screen")
		assert.strictEqual(holderFor(all, words), "screen")
	})

	it("shows what someone else added when the workspace nudges it, before any pulse", async () => {
		const { board, layer, nudge } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(HtmlLocator.role("button", { name: "Card" })).toExist()
			board.designs.edit(
				"f",
				0,
				[
					{
						id: "o9",
						_tag: "AddLayer",
						layer: "badge",
						kind: "frame",
						home: { parent: "card" },
						place: "p",
						name: "Badge by Cy",
					},
				],
				person("cy@example.com", 60_000),
			)
			// a nudge for another design reads nothing here
			yield* nudge("other")
			yield* TestHost.settle
			yield* page.expect(HtmlLocator.role("button", { name: "Badge by Cy" })).toBeAbsent()
			// no pulse and no time passing: the nudge alone brings it
			yield* nudge("f")
			yield* TestHost.settle
			yield* page.expect(HtmlLocator.role("button", { name: "Badge by Cy" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("looks further with the arrows while nothing is picked, and zooms where it is clicked with Z", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			const arrow = { key: "ArrowRight", code: "ArrowRight", mod: false, alt: false }
			const looks = () =>
				cameraOf(String(page.root.get(Locator.attr("data-plane", "")).attrs?.["style"]))
			const was = looks()
			yield* page.mounted(Track, { _tag: "PressedStageKey", ...arrow, shift: false })
			const moved = looks()
			yield* page.mounted(Track, { _tag: "PressedStageKey", ...arrow, shift: true })
			const further = looks()
			assert.isAbove(moved.x - was.x, 0)
			assert.isAbove(further.x - moved.x, moved.x - was.x)
			yield* page.mounted(Track, { _tag: "ZoomedAt", x: 100, y: 50, out: false })
			const zoomed = looks()
			assert.isAbove(zoomed.zoom, further.zoom)
			// the point clicked stays under the pointer
			assert.closeTo(100 / zoomed.zoom + zoomed.x, 100 / further.zoom + further.x, 1e-6)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("keeps the hand until another tool is picked or Escape puts it down", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			const canvas = HtmlLocator.role("application", { name: "Canvas" })
			const hand = toolInBar("Pan")
			yield* page.click(hand)
			yield* page.expect(hand).toHaveAttribute("aria-pressed", "true")
			yield* page.expect(canvas).toHaveAttribute("data-panning", "")
			yield* page.click(toolInBar("Add frame"))
			yield* page.expect(hand).toHaveAttribute("aria-pressed", "false")
			yield* page.click(hand)
			yield* page.mounted(Track, {
				_tag: "PressedStageKey",
				key: "Escape",
				code: "Escape",
				mod: false,
				shift: false,
				alt: false,
			})
			yield* page.expect(hand).toHaveAttribute("aria-pressed", "false")
			yield* page.expect(toolInBar("Move")).toHaveAttribute("aria-pressed", "true")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN: the bar and the header drew some of their buttons only with a layer picked, so the
	// rest slid sideways under the pointer and a click meant for one tool landed on another
	it("keeps every tool and header action in its place, off while it does not apply", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			const copy = HtmlLocator.role("button", { name: "Copy HTML" })
			// nothing picked: there, and off
			yield* page.expect(copy).toBeDisabled()
			// a picture goes on empty canvas in a frame of its own, as a shape does
			yield* page.expect(HtmlLocator.label("Add a picture")).toBeDisabled(false)
			yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
			// picked: it answers
			yield* page.expect(copy).toBeDisabled(false)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN by a new person: a frame on the canvas was picked by a drag and did not move, and what
	// was added on empty canvas appeared at the far top left
	it("carries a frame on the canvas to where it is let go, and says nothing of stacking", async () => {
		const { board, layer } = seeded()
		const card = () => read(board).find((each) => each.id === "card")?.styles
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			for (const phase of ["start", "move", "end"] as const) {
				yield* page.mounted(Track, {
					_tag: "MovedLayer",
					layer: "card",
					phase,
					dx: 80,
					dy: 60,
					from: { x: 0, y: 0 },
				})
			}
			yield* TestHost.settle
			assert.deepStrictEqual([card()?.["left"], card()?.["top"]], ["80px", "60px"])
			yield* page.expect(Locator.text("This frame stacks its layers")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("carries a copy with alt: the frame stays, with one undo for the copy and what is in it", async () => {
		const { board, layer } = seeded()
		const frames = () => read(board).filter((each) => each.name === "Card")
		const canvas = HtmlLocator.role("application", { name: "Canvas" })
		const before = read(board).length
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			const drawn = Locator.inside(canvas, Locator.text("Hello there"))
			yield* page.mounted(Track, carried("start", true))
			// drawn as it is carried, beside the one that stays
			yield* page.expect(drawn).toHaveCount(2)
			// alt let go on the way: the frame itself is carried again
			yield* page.mounted(Track, carried("move", false))
			yield* page.expect(drawn).toHaveCount(1)
			yield* page.mounted(Track, carried("end", true))
			assert.deepStrictEqual(
				frames().map((each) => [each.styles["left"], each.styles["top"]]),
				[
					[undefined, undefined],
					["80px", "60px"],
				],
			)
			const copy = frames().find((each) => each.id !== "card")
			yield* page.expect(canvas).toHaveAttribute("data-selected", copy?.id ?? "")
			assert.strictEqual(
				read(board).find((each) => each.parent === copy?.id && each.kind === "text")?.content,
				"Hello there",
			)
			yield* page.press("z", { code: "KeyZ", meta: true })
			assert.strictEqual(read(board).filter((each) => !each.deleted).length, before)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("puts a copy where a layer laid out by its frame is let go with alt, and keeps it where it is", async () => {
		const { board, layer } = seeded()
		const texts = () => read(board).filter((each) => each.content === "Hello there")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.mounted(Track, {
				_tag: "DroppedLayer",
				layer: "title",
				over: "title",
				where: "before",
				copy: true,
			})
			yield* TestHost.settle
			assert.deepStrictEqual(
				texts().map((each) => each.parent),
				["card", "card"],
			)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN by a new person: the rectangle tool made a rectangle at once, not where or as large as
	// they dragged
	it("draws a shape where and as large as it is dragged, and adds it at a click", async () => {
		const { board, layer } = seeded()
		// the frame made around each is named after it, and stands on the page
		const shapes = () =>
			read(board).filter((each) => each.name === "Rectangle" && each.parent !== null)
		const holder = (shape: { parent: string | null } | undefined) =>
			read(board).find((each) => each.id === shape?.parent)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.mounted(Track, { _tag: "Viewed", width: 1000, height: 800, all: null })
			const hint = Locator.text("Drag on the canvas to draw it")
			// the tool is taken in hand: nothing is made yet
			yield* page.click(HtmlLocator.role("button", { name: "Add rectangle" }))
			yield* page.expect(hint).toExist()
			assert.lengthOf(shapes(), 0)
			// dragged from 500,300 to 700,450 on empty canvas
			const box = { x: 500, y: 300, width: 200, height: 150 }
			yield* page.mounted(Track, { _tag: "Marquee", box })
			yield* page.mounted(Track, { _tag: "Marquee", box: null })
			yield* page.mounted(Track, { _tag: "Drew", box, over: null })
			const [first] = shapes()
			assert.deepStrictEqual([first?.styles["width"], first?.styles["height"]], ["200px", "150px"])
			// and the tool is put down
			yield* page.expect(hint).toBeAbsent()
			// a click 300 to the right: its starting size, around the click
			yield* page.click(HtmlLocator.role("button", { name: "Add rectangle" }))
			yield* page.mounted(Track, {
				_tag: "Drew",
				box: { x: 800, y: 300, width: 0, height: 0 },
				over: null,
			})
			yield* TestHost.settle
			const second = shapes().find((each) => each.id !== first?.id)
			assert.deepStrictEqual(
				[second?.styles["width"], second?.styles["height"]],
				["120px", "120px"],
			)
			// each where it was put: the first's corner at the press, the second's middle at the click
			const one = holder(first)?.styles
			const two = holder(second)?.styles
			assert.strictEqual(px(two?.["left"]) + 60 - px(one?.["left"]), 300)
			assert.strictEqual(px(two?.["top"]) + 60 - px(one?.["top"]), 0)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN by a new person: the text tool made its text at once, elsewhere; their click to put it
	// where they wanted took its caret, and the words they typed then worked the tools' keys
	it("puts a text where it is clicked, open to be written in, and as wide as it is dragged", async () => {
		const { board, layer } = seeded()
		const texts = () =>
			read(board).filter((each) => each.kind === "text" && each.id !== "title" && !each.deleted)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.mounted(Track, { _tag: "Viewed", width: 1000, height: 800, all: null })
			const before = texts().length
			// the tool is taken in hand: nothing is made yet, and it says how to put it down
			yield* page.click(HtmlLocator.role("button", { name: "Add text" }))
			yield* page.expect(Locator.text("Click where the text goes", { exact: false })).toExist()
			assert.lengthOf(texts(), before)
			// a click: the text is made there, and is the one being typed in
			yield* page.mounted(Track, {
				_tag: "Drew",
				box: { x: 500, y: 300, width: 0, height: 0 },
				over: null,
			})
			yield* TestHost.settle
			const made = texts().find((each) => each.content === "Text")
			assert.isDefined(made)
			yield* page.mounted(TypeWords, { _tag: "ClosedText", layer: made?.id ?? "", content: "Text" })
			// dragged 240 wide: as wide as that, its height its words'
			yield* page.click(HtmlLocator.role("button", { name: "Add text" }))
			yield* page.mounted(Track, {
				_tag: "Drew",
				box: { x: 500, y: 500, width: 240, height: 40 },
				over: null,
			})
			yield* TestHost.settle
			const wide = texts().find((each) => each.styles["width"] === "240px")
			assert.isDefined(wide)
			assert.isUndefined(wide?.styles["height"])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN (KIR-637): a text made with a click was a box 48 px wide, and "Check words here" wrapped
	// to three lines. A click, even one that wandered a few pixels, is a box that grows with its
	// words on one line; a box dragged out keeps its width and wraps
	it("makes a text clicked as wide as its words, and a text dragged as wide as it was dragged", async () => {
		const { board, layer } = seeded()
		const texts = () =>
			read(board).filter((each) => each.kind === "text" && each.id !== "title" && !each.deleted)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.mounted(Track, { _tag: "Viewed", width: 1000, height: 800, all: null })
			const before = texts().length
			// a plain click, and one that wandered a few pixels: both grow with their words
			for (const [y, wobble] of [
				[300, 0],
				[360, 9],
			] as const) {
				yield* page.click(HtmlLocator.role("button", { name: "Add text" }))
				yield* page.mounted(Track, {
					_tag: "Drew",
					box: { x: 500, y, width: wobble, height: wobble },
					over: null,
				})
				yield* TestHost.settle
			}
			const clicked = texts().slice(before)
			assert.lengthOf(clicked, 2)
			for (const text of clicked) {
				assert.strictEqual(text.styles["width"], "max-content")
			}
			// dragged out 240 wide: that width, which wraps its words
			yield* page.click(HtmlLocator.role("button", { name: "Add text" }))
			yield* page.mounted(Track, {
				_tag: "Drew",
				box: { x: 500, y: 500, width: 240, height: 30 },
				over: null,
			})
			yield* TestHost.settle
			const dragged = texts().find((each) => each.styles["width"] === "240px")
			assert.isDefined(dragged)
			assert.notStrictEqual(dragged?.styles["white-space"], "nowrap")
			// a drag as wide as a word is still a box of its own: its height is its words'
			yield* page.click(HtmlLocator.role("button", { name: "Add text" }))
			yield* page.mounted(Track, {
				_tag: "Drew",
				box: { x: 500, y: 560, width: 60, height: 0 },
				over: null,
			})
			yield* TestHost.settle
			assert.isDefined(texts().find((each) => each.styles["width"] === "60px"))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN by a new person: a shape dragged out over a frame joined the end of its stack
	it("places a shape drawn over a frame where it was dragged, inside that frame", async () => {
		const { board, layer } = seeded()
		const find = (id: string) => read(board).find((each) => each.id === id)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Add rectangle" }))
			// the card starts at 100,100 on the stage; dragged from 140,160, 80 wide and 50 high
			yield* page.mounted(Track, {
				_tag: "Drew",
				box: { x: 140, y: 160, width: 80, height: 50 },
				over: "card",
				homes: [{ layer: "card", x: 100, y: 100 }],
			})
			yield* TestHost.settle
			const made = read(board).find((each) => each.name === "Rectangle")
			assert.strictEqual(made?.parent, "card")
			assert.deepStrictEqual(
				[
					made?.styles["position"],
					made?.styles["left"],
					made?.styles["top"],
					made?.styles["width"],
					made?.styles["height"],
				],
				["absolute", "40px", "60px", "80px", "50px"],
			)
			// the frame is the origin of those offsets, and nothing is said of stacking
			assert.strictEqual(find("card")?.styles["position"], "relative")
			yield* page.expect(Locator.text("This frame stacks its layers")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("puts a shape drawn over a frame that lays its layers out into its flow, where it was drawn", async () => {
		const { board, layer } = seeded()
		const made = () => read(board).find((each) => each.name === "Rectangle")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Add rectangle" }))
			yield* page.mounted(Track, {
				_tag: "Drew",
				box: { x: 140, y: 100, width: 80, height: 50 },
				over: "card",
				homes: [{ layer: "card", x: 100, y: 100, slot: { beside: "title", where: "before" } }],
			})
			yield* TestHost.settle
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const styles = made()?.styles ?? {}
		assert.strictEqual(made()?.parent, "card")
		assert.deepStrictEqual([styles["width"], styles["height"]], ["80px", "50px"])
		assert.deepStrictEqual([styles["position"], styles["left"]], [undefined, undefined])
		const title = read(board).find((each) => each.id === "title")
		assert.isTrue((made()?.place ?? "") < (title?.place ?? ""))
	})

	it("puts a layer carried into another frame in it: at a place of its own, or in its flow", async () => {
		const { board, layer } = seeded()
		board.designs.edit(
			"f",
			0,
			[
				{
					id: "o-other",
					_tag: "AddLayer",
					layer: "other",
					kind: "frame",
					home: { page: FIRST_PAGE },
					place: "z",
					name: "Other",
					styles: { display: "flex" },
				},
			],
			person(BEA, 9),
		)
		const find = (id: string) => read(board).find((each) => each.id === id)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(layerRow("Hello there"))
			const spot = { layer: "title", left: 12, top: 8, width: 90, height: 20 }
			yield* page.mounted(Track, {
				_tag: "Freed",
				frame: "other",
				spot: { ...spot, wide: false, tall: false, slot: null },
			})
			yield* TestHost.settle
			assert.strictEqual(find("title")?.parent, "other")
			assert.deepInclude(find("title")?.styles, { position: "absolute", left: "12px", top: "8px" })
			assert.strictEqual(find("other")?.styles["position"], "relative")
			yield* page.mounted(Track, {
				_tag: "MovedLayer",
				layer: "title",
				phase: "end",
				dx: -200,
				dy: 0,
				from: { x: 12, y: 8 },
				into: { frame: "card", dx: 300, dy: 0, slot: { beside: null, where: "after" } },
			})
			yield* TestHost.settle
			assert.strictEqual(find("title")?.parent, "card")
			assert.isUndefined(find("title")?.styles["position"])
			assert.isUndefined(find("title")?.styles["left"])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("moves a layer in its frame's flow a place earlier with an arrow", async () => {
		const { board, layer } = seeded()
		board.designs.edit(
			"f",
			0,
			[
				{
					id: "o-second",
					_tag: "AddLayer",
					layer: "second",
					kind: "text",
					home: { parent: "card" },
					place: "z",
					content: "Second",
				},
			],
			person(BEA, 9),
		)
		const place = (id: string) => read(board).find((each) => each.id === id)?.place ?? ""
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(layerRow("Second"))
			assert.isTrue(place("second") > place("title"))
			yield* page.keydown(HtmlLocator.role("application", { name: "Canvas" }), "ArrowUp", {
				code: "ArrowUp",
			})
			yield* TestHost.settle
			assert.isTrue(place("second") < place("title"))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("takes a layer out of its frame's flow where it is with alt and P, and puts it back", async () => {
		const { board, layer } = seeded()
		const title = () => read(board).find((each) => each.id === "title")
		const canvas = HtmlLocator.role("application", { name: "Canvas" })
		const was = title()
		const spot = { layer: "title", left: 16, top: 24, width: 358, height: 22, tall: false }
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(layerRow("Hello there"))
			yield* page
				.expect(HtmlLocator.label("Absolute position"))
				.toHaveAttribute("aria-checked", "false")
			yield* page.mounted(Track, {
				_tag: "MeasuredSpots",
				spots: [{ ...spot, wide: true, slot: { beside: null, where: "after" } }],
			})
			yield* page.keydown(canvas, "π", { code: "KeyP", alt: true })
			// its frame gave it its width, so it keeps that as its own
			assert.deepInclude(title()?.styles, {
				position: "absolute",
				left: "16px",
				top: "24px",
				width: "358px",
			})
			assert.isUndefined(title()?.styles["height"])
			assert.strictEqual(
				read(board).find((each) => each.id === "card")?.styles["position"],
				"relative",
			)
			// its row says so
			yield* page
				.expect(
					Locator.inside(
						HtmlLocator.role("region", { name: "Layers" }),
						HtmlLocator.role("img", { name: "Absolute position" }),
					),
				)
				.toExist()
			yield* page.keydown(canvas, "π", { code: "KeyP", alt: true })
			assert.isUndefined(title()?.styles["position"])
			assert.isUndefined(title()?.styles["left"])
			assert.strictEqual(title()?.parent, was?.parent)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN: the text tool pressed twice made two texts
	it("makes one text when the text tool is pressed twice", async () => {
		const { board, layer } = seeded()
		const texts = () => read(board).filter((each) => each.kind === "text").length
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			const before = texts()
			yield* page.click(HtmlLocator.role("button", { name: "Add text" }))
			yield* page.click(HtmlLocator.role("button", { name: "Add text" }))
			assert.strictEqual(texts(), before + 1)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("adds nothing when a shape being dragged out is given up, and Escape puts the tool down", async () => {
		const { board, layer } = seeded()
		const count = () => read(board).length
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			const hint = Locator.text("Drag on the canvas to draw it")
			const before = count()
			yield* page.click(HtmlLocator.role("button", { name: "Add ellipse" }))
			yield* page.mounted(Track, {
				_tag: "Marquee",
				box: { x: 500, y: 300, width: 200, height: 150 },
			})
			// Escape while dragging: the stage gives the box up and says nothing was drawn
			yield* page.mounted(Track, { _tag: "Marquee", box: null })
			assert.strictEqual(count(), before)
			// the tool is still in hand; Escape again puts it down
			yield* page.expect(hint).toExist()
			yield* page.mounted(Track, {
				_tag: "PressedStageKey",
				key: "Escape",
				code: "Escape",
				mod: false,
				shift: false,
				alt: false,
			})
			yield* page.expect(hint).toBeAbsent()
			assert.strictEqual(count(), before)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("puts what is added on empty canvas in the middle of what the stage shows", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.mounted(Track, { _tag: "Viewed", width: 1000, height: 800, all: null })
			yield* page.click(HtmlLocator.role("button", { name: "Add rectangle" }))
			yield* page.click(HtmlLocator.role("button", { name: "Add rectangle" }))
			const around = read(board).find((each) => each.kind === "frame" && each.id !== "card")
			assert.isDefined(around)
			assert.match(around?.styles["left"] ?? "", /^-?\d+px$/)
			assert.match(around?.styles["top"] ?? "", /^-?\d+px$/)
			// the rectangle is in it
			assert.isDefined(read(board).find((each) => each.parent === around?.id))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN, KIR-248: a new frame is a phone's size, 844 tall: on a stage that shows less, its foot
	// ran under the toolbar. It is brought in whole; one that fits keeps the view at 100%
	it("brings a new frame taller than the stage into view, and leaves one that fits", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.mounted(Track, { _tag: "Viewed", width: 1000, height: 800, all: null })
			yield* page.expect(zoomLevel("100%")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Add frame" }))
			yield* page.click(HtmlLocator.role("button", { name: "Add frame" }))
			yield* page.expect(zoomLevel("100%")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.mounted(Track, { _tag: "Viewed", width: 1000, height: 1400, all: null })
			yield* page.click(HtmlLocator.role("button", { name: "Add frame" }))
			yield* page.click(HtmlLocator.role("button", { name: "Add frame" }))
			yield* page.expect(zoomLevel("100%")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN: a layer added to a frame went to the end of its stack, and nothing said why
	it("says how a layer is placed freely when one is added to a frame", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			const hint = Locator.text("This frame stacks its layers")
			yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
			yield* page.expect(hint).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Add rectangle" }))
			yield* page.click(HtmlLocator.role("button", { name: "Add rectangle" }))
			yield* page.expect(hint).toExist()
			// said once a visit: the next press puts it away, and the next add does not say it again
			yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
			yield* page.expect(hint).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Add ellipse" }))
			yield* page.click(HtmlLocator.role("button", { name: "Add ellipse" }))
			yield* page.expect(hint).toBeAbsent()
			// a carry that goes nowhere still says why, every time
			yield* page.mounted(Track, { _tag: "LetGo", layer: "title", over: null, where: "inside" })
			yield* page.expect(hint).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// What a stranger cannot guess: said on the screen where it happens.
	it("says how a layer is placed freely when one carried in a stacking frame goes nowhere", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			const hint = Locator.text("This frame stacks its layers")
			// let go over another layer: it moves, and nothing is said
			yield* page.mounted(Track, { _tag: "LetGo", layer: "title", over: "card", where: "before" })
			yield* page.expect(hint).toBeAbsent()
			// let go over nothing: it stays, and the page says why
			yield* page.mounted(Track, { _tag: "LetGo", layer: "title", over: null, where: "inside" })
			yield* page.expect(hint).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says what the pen's keys do while the pen is up", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			const start = Locator.text("Click to start a path", { exact: false })
			yield* page.expect(start).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Pen" }))
			yield* page.expect(start).toExist()
			const frame = { id: "card", left: 0, top: 0, borderLeft: 0, borderTop: 0 }
			yield* page.mounted(PenTrack, { _tag: "PenPressed", x: 10, y: 10, frame })
			yield* page.expect(Locator.text("Enter keeps the path")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Pen" }))
			yield* page.expect(Locator.text("Enter keeps the path")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("shows a text's words in its field, and what a nameless layer goes by", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
			yield* page.expect(HtmlLocator.label("Words")).toHaveValue("Hello there")
			yield* page.expect(HtmlLocator.label("Name")).toHaveAttribute("placeholder", "Hello there")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// Escape, or a touch the browser took for a scroll: nothing of the carry is kept.
	it("pins a badge to its frame's right and bottom where it is, and moves it by those", async () => {
		const { layer, board } = world((made) => {
			made.docs.create({ id: "f", kind: "design", title: "Home screen" }, person(BEA, 2), "k1")
			made.designs.edit(
				"f",
				0,
				[
					{
						id: "o1",
						_tag: "AddLayer",
						layer: "card",
						kind: "frame",
						home: { page: FIRST_PAGE },
						place: "i",
						name: "Card",
						styles: { position: "relative", width: "200px", height: "100px" },
					},
					{
						id: "o2",
						_tag: "AddLayer",
						layer: "badge",
						kind: "frame",
						home: { parent: "card" },
						place: "i",
						name: "Badge",
						styles: { position: "absolute", left: "150px", top: "10px", width: "40px" },
					},
				],
				person(BEA, 4),
			)
		})
		const badge = () => read(board).find((each) => each.id === "badge")?.styles ?? {}
		const canvas = HtmlLocator.role("application", { name: "Canvas" })
		const spot = { layer: "badge", width: 40, height: 20, wide: false, tall: false, slot: null }
		const room = { width: 200, height: 100 }
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(layerRow("Badge"))
			yield* page.mounted(Track, {
				_tag: "MeasuredSpots",
				spots: [{ ...spot, left: 150, top: 10, room }],
			})
			yield* page.change(HtmlLocator.label("Horizontal constraint"), "end")
			assert.deepInclude(badge(), { right: "10px", width: "40px", top: "10px" })
			assert.isUndefined(badge()["left"])
			yield* page.expect(HtmlLocator.label("Right", { exact: true })).toHaveValue("10")
			// the arrows and a carry move it by the edge it keeps to
			yield* page.keydown(canvas, "ArrowLeft", { code: "ArrowLeft" })
			assert.strictEqual(badge()["right"], "11px")
			const carried = { _tag: "MovedLayer", layer: "badge", dy: 5 } as const
			const from = { x: 149, y: 10 }
			yield* page.mounted(Track, { ...carried, phase: "start", dx: 0, from })
			yield* page.mounted(Track, { ...carried, phase: "end", dx: -20, from })
			assert.deepInclude(badge(), { right: "31px", top: "15px" })
			assert.isUndefined(badge()["left"])
			// and in the middle, down
			yield* page.mounted(Track, {
				_tag: "MeasuredSpots",
				spots: [{ ...spot, left: 129, top: 15, room }],
			})
			yield* page.change(HtmlLocator.label("Vertical constraint"), "center")
			assert.deepInclude(badge(), { top: "calc(50% - 25px)", translate: "0 -50%" })
			yield* page.change(HtmlLocator.label("Down from the center"), "4")
			assert.strictEqual(badge()["top"], "calc(50% + 4px)")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("drags a flex frame's padding on the canvas, shown to the others as it goes and undone at once", async () => {
		const { layer, board, sent } = world((made) => {
			made.docs.create({ id: "f", kind: "design", title: "Home screen" }, person(BEA, 2), "k1")
			made.designs.edit(
				"f",
				0,
				[
					{
						id: "o1",
						_tag: "AddLayer",
						layer: "card",
						kind: "frame",
						home: { page: FIRST_PAGE },
						place: "i",
						name: "Card",
						styles: { display: "flex", width: "200px", height: "100px" },
					},
				],
				person(BEA, 4),
			)
		})
		const card = () => read(board).find((each) => each.id === "card")?.styles ?? {}
		const gesture = () => JSON.stringify(sent.at(-1)?.at)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(layerRow("Card"))
			yield* page.mounted(Track, {
				_tag: "Measured",
				box: { x: 0, y: 0, width: 200, height: 100 },
				lie: { width: 200, height: 100, turn: 0 },
			})
			yield* page.mounted(Track, {
				_tag: "MeasuredSpots",
				spots: [],
				held: {
					frame: "card",
					width: 200,
					height: 100,
					inner: { width: 200, height: 100 },
					spots: [],
				},
			})
			const pulled = { _tag: "Pulled", spacing: "left", dy: 0, alt: true, shift: false } as const
			yield* page.mounted(SPACING_PULLS.left, { ...pulled, phase: "start", dx: 0 })
			yield* page.mounted(SPACING_PULLS.left, { ...pulled, phase: "move", dx: 24 })
			yield* page.expect(Locator.text("Left padding 24")).toExist()
			assert.include(gesture(), "24px")
			// nothing is kept until it is let go
			assert.isUndefined(card()["padding-left"])
			yield* page.mounted(SPACING_PULLS.left, { ...pulled, phase: "end", dx: 32 })
			assert.deepInclude(card(), { "padding-left": "32px", "padding-right": "32px" })
			yield* page.expect(Locator.text("Left padding 32")).toBeAbsent()
			yield* page.press("z", { code: "KeyZ", meta: true })
			assert.isUndefined(card()["padding-left"])
			assert.isUndefined(card()["padding-right"])
			// one given up keeps nothing
			yield* page.mounted(SPACING_PULLS.left, { ...pulled, phase: "start", dx: 0 })
			yield* page.mounted(SPACING_PULLS.left, { ...pulled, phase: "move", dx: 24 })
			yield* page.mounted(SPACING_PULLS.left, { _tag: "GaveUp" })
			assert.isUndefined(card()["padding-left"])
			assert.notInclude(gesture(), "24px")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("keeps nothing of a carry or a resize that was given up, and tells the others so", async () => {
		const { layer, board, sent } = world((made) => {
			made.docs.create({ id: "f", kind: "design", title: "Home screen" }, person(BEA, 2), "k1")
			made.designs.edit(
				"f",
				0,
				[
					{
						id: "o1",
						_tag: "AddLayer",
						layer: "card",
						kind: "frame",
						home: { page: FIRST_PAGE },
						place: "i",
						name: "Card",
					},
					{
						id: "o2",
						_tag: "AddLayer",
						layer: "badge",
						kind: "frame",
						home: { parent: "card" },
						place: "i",
						name: "Badge",
						styles: { position: "absolute", left: "10px", top: "10px", width: "40px" },
					},
				],
				person(BEA, 4),
			)
		})
		const badge = () => read(board).find((each) => each.id === "badge")?.styles
		const gesture = () => JSON.stringify(sent.at(-1)?.at)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Badge" }))
			const from = { x: 10, y: 10 }
			for (const phase of ["start", "move"] as const) {
				yield* page.mounted(Track, {
					_tag: "MovedLayer",
					layer: "badge",
					phase,
					dx: 80,
					dy: 60,
					from,
				})
			}
			// the others are shown it where it is carried
			assert.include(gesture(), "90px")
			yield* page.mounted(Track, { _tag: "GaveUp" })
			// and then that it is not carried at all; the board holds what it held
			assert.notInclude(gesture(), "90px")
			assert.deepStrictEqual(badge(), {
				position: "absolute",
				left: "10px",
				top: "10px",
				width: "40px",
			})
			// a side pulled and given up: this page too draws it as the board has it
			yield* page.mounted(Track, {
				_tag: "Measured",
				box: { x: 10, y: 10, width: 40, height: 20 },
				lie: { width: 40, height: 20, turn: 0 },
			})
			for (const phase of ["start", "move"] as const) {
				yield* page.mounted(Track, { _tag: "DraggedHandle", edge: "right", phase, dx: 60, dy: 0 })
			}
			assert.include(gesture(), "100px")
			yield* page
				.expect(
					Locator.inside(
						HtmlLocator.role("region", { name: "Layout" }),
						HtmlLocator.label("Width"),
					),
				)
				.toHaveValue("100")
			yield* page.mounted(Track, { _tag: "GaveUp" })
			assert.notInclude(gesture(), "100px")
			assert.strictEqual(badge()?.["width"], "40px")
			// let go after that, the handle says nothing more: there is no resize left to end
			yield* page
				.expect(
					Locator.inside(
						HtmlLocator.role("region", { name: "Layout" }),
						HtmlLocator.label("Width"),
					),
				)
				.toHaveValue("40")
			// turned by its handle and given up: the same
			for (const phase of ["start", "move"] as const) {
				yield* page.mounted(Track, { _tag: "Turned", phase, dx: 40, dy: 40, shift: false })
			}
			assert.include(gesture(), "rotate")
			yield* page.mounted(Track, { _tag: "GaveUp" })
			assert.notInclude(gesture(), "rotate")
			assert.isUndefined(badge()?.["rotate"])
			// the same carry let go is kept: the giving up, not the carry, is what kept nothing
			for (const phase of ["start", "move", "end"] as const) {
				yield* page.mounted(Track, {
					_tag: "MovedLayer",
					layer: "badge",
					phase,
					dx: 80,
					dy: 60,
					from,
				})
			}
			yield* TestHost.settle
			assert.strictEqual(badge()?.["left"], "90px")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
