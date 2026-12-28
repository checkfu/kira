import { FIRST_PAGE } from "@kira/board/Designs"
import { person } from "@kira/board/Values"
import { Deferred, Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { HtmlLocator } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { BringBack } from "../src/BringBack.ts"
import { DesignPage } from "../src/design/DesignPage.ts"
import type { designTrail } from "../src/design/DesignPage.ts"
import { DocsSidebar } from "../src/DocsSidebar.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A design file's page and its sidebar on a real board: the canvas is the board's layers drawn
// as elements, and a frame added on the page is in the board after.

/** What a header's trail reads, crumb by crumb. */
export const labels = (trail: ReturnType<typeof designTrail>) => trail.map((each) => each.label)

/** The page as the shell draws it: inside the words, the clock and the toasts. */
export const File = Html.component({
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
								// the shell hears "Bring it back", as in app.ts
								BringBack(h, { key: "bring-back" }),
							],
						}),
				}),
		}),
})

/** What is in the page header's trail, where the design's name stands. */
export const inTrail = (locator: Locator.Locator) =>
	Locator.inside(HtmlLocator.role("navigation", { name: "Breadcrumb" }), locator)

/** A key pressed in a field, as leftBy reads one: taken when the field's own handler took it. */
export const press = (key: string, taken = false) => ({ key, taken })

/** An element under a click, as linkAt reads one: its link, or none. */
export const linking = (link: string | null) => ({ getAttribute: () => link })

export const seeded = (designEdits: Effect.Effect<void> | null = null) =>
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

export const read = (board: ReturnType<typeof world>["board"]) =>
	board.designs.edit("f", 0, [], person(BEA, 9)).layers

/** A new design with nothing on it, its edits waiting for `designEdits`. */
export const emptyDesign = (designEdits: Effect.Effect<void>) =>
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
export const framesHolding = (board: ReturnType<typeof world>["board"]) => {
	const layers = read(board).filter((each) => !each.deleted)
	return layers
		.filter((each) => each.parent === null)
		.map((frame) => [
			frame.name,
			layers.filter((each) => each.parent === frame.id).map((each) => each.kind),
		])
}

/** A design's edits held back until `letGo`, once `state.on` is set. */
export const holding = () => {
	const state = { on: false, release: Deferred.makeUnsafe<void>() }
	const wait = Effect.suspend(() => (state.on ? Deferred.await(state.release) : Effect.void))
	const letGo = Effect.suspend(() => {
		state.on = false
		return Deferred.succeed(state.release, undefined)
	})
	return { state, wait, letGo }
}

/** The layers made beyond the seeded frame and its text. */
export const others = (board: ReturnType<typeof world>["board"]) =>
	read(board).filter((each) => !each.deleted && !["card", "title"].includes(each.id))

export const topFrames = (board: ReturnType<typeof world>["board"]) =>
	board.designs
		.edit("f", 0, [], person(BEA, 9))
		.layers.filter((layer) => layer.parent === null)
		.map((layer) => layer.name)

export const frameNamed = (board: ReturnType<typeof world>["board"], name: string) =>
	read(board).find((each) => each.name === name)?.id ?? ""

/** How many changes the board has written to the design's canvas: each is a step for ⌘Z. */
export const canvasLines = (board: ReturnType<typeof world>["board"]) =>
	board.history("doc", "f").filter((each) => each.field === "canvas").length

/** Words drawn on the canvas. */
export const canvasText = (words: string) =>
	Locator.inside(HtmlLocator.role("application", { name: "Canvas" }), Locator.text(words))

/** A layer with nothing but where it is. */
export const plain = (
	id: string,
	kind: "frame" | "text",
	parent: string | null,
	place: string,
) => ({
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
	opening: false,
	around: false,
	master: null,
	textStyle: null,
	link: null,
	styles: {},
})

/** A frame with these styles, for reading a design's colors. */
export const styled = (id: string, styles: Record<string, string>, deleted = false) => ({
	...plain(id, "frame", null, "i"),
	styles,
	deleted,
})

/** As much of a layer as says whether it holds others. */
export const held = (
	id: string,
	kind: "frame" | "text",
	parent: string | null,
	styles: Readonly<Record<string, string>> = {},
) => ({ id, kind, parent, styles, deleted: false, master: null, locked: false })

/** Each side of a box's property, with one value. */
export const four = (prefix: string, suffix: string, value: string) =>
	Object.fromEntries(
		["top", "right", "bottom", "left"].map((side) => [`${prefix}${side}${suffix}`, value]),
	)
/** Each corner's radius, with one value. */
export const corners = (value: string) =>
	Object.fromEntries(
		["top-left", "top-right", "bottom-right", "bottom-left"].map((corner) => [
			`border-${corner}-radius`,
			value,
		]),
	)

/** A layer's row in the layers list, by the start of its name. */
/** The codes of the keys a binding names that are not a letter or a digit. */
export const KEY_CODES = new Map([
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
export const ENTER = { key: "Enter", code: "Enter", mod: false, shift: false, alt: false }

/** A tool's button in the strip of tools, by its name. */
export const toolInBar = (name: string) =>
	Locator.inside(
		HtmlLocator.role("toolbar", { name: "Tools" }),
		HtmlLocator.role("button", { name }),
	)

export const zoomLevel = (label: string) =>
	Locator.inside(
		HtmlLocator.role("group", { name: "Zoom" }),
		HtmlLocator.role("button", { name: label }),
	)

export const boxAt = (x: number, y: number) => ({ x, y, width: 100, height: 40 })

export const drawnAs = (id: string) =>
	Locator.inside(
		HtmlLocator.role("application", { name: "Canvas" }),
		Locator.attr("data-layer", id),
	)

export const layerRow = (name: string) =>
	HtmlLocator.role("button", { name: new RegExp(`^${name}`) }).pipe(
		Locator.inside(HtmlLocator.role("region", { name: "Layers" })),
	)

/** Where the canvas looks, read back from how its plane is drawn; it fails when it is not drawn so. */
export const cameraOf = (style: string) => {
	const drawn = /translate\((-?[\d.e-]+)px, (-?[\d.e-]+)px\) scale\(([\d.e-]+)\)/u.exec(style)
	if (drawn === null) {
		throw new Error(`the plane is not drawn by a camera: ${style}`)
	}
	const [x = 0, y = 0, zoom = 1] = drawn.slice(1).map(Number)
	return { x: -x / zoom, y: -y / zoom, zoom }
}

/** A length in pixels, as a number: "80px" is 80. */
export const px = (value: string | undefined) => Number((value ?? "").replace("px", ""))

/** A section of the inspector, and the fields it shows. */
export const region = (name: string) => HtmlLocator.role("region", { name })
export const fieldsIn = (name: string) => Locator.tag("input").pipe(Locator.inside(region(name)))

export const item = (name: RegExp) => HtmlLocator.role("menuitem", { name })

export const row = (name: string) =>
	Locator.inside(
		HtmlLocator.role("region", { name: "Pages" }),
		HtmlLocator.role("button", { name }),
	)

export const carried = (phase: "start" | "move" | "end", copy: boolean) => ({
	_tag: "MovedLayer" as const,
	layer: "card",
	phase,
	dx: 80,
	dy: 60,
	from: { x: 0, y: 0 },
	copy,
})

export const pageItem = (name: string) =>
	HtmlLocator.role("menuitem", { name: new RegExp(`^${name}`, "u") })

/** One kind of token in the Theme tab. */
export const tokensOfKind = (name: string) => HtmlLocator.role("region", { name: `${name} tokens` })

/** A field of one kind of token, by its label. */
export const tokenField = (name: string, label: string) =>
	Locator.inside(tokensOfKind(name), HtmlLocator.label(label, { exact: true }))
