import { heldAfter } from "../src/design/HeldKeys.ts"
import { askedBy } from "../src/design/NumberZoom.ts"
import { FIRST_PAGE } from "@kira/board/Designs"
import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { DesignPage } from "../src/design/DesignPage.ts"
import {
	actionOf,
	boldToggled,
	DESIGN_KEYS,
	heardOnRow,
	TEXT_KEYS,
	textStyled,
} from "../src/design/Keys.ts"
import type { Pressed } from "../src/design/Keys.ts"
import { GuideDrag } from "../src/design/GuideDrag.ts"
import { Track } from "../src/design/StageTrack.ts"
import { inView } from "../src/design/Walk.ts"
import { NowProvider } from "../src/Now.ts"
import { AppShell } from "../src/ui/uicontext/components/AppShell.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// Every key a design binds: each once, each written as the keys sheet reads them.

/** A key pressed with these modifiers held. */
const press = (key: string, code: string, held: Partial<Pressed> = {}): Pressed => ({
	key,
	code,
	mod: false,
	shift: false,
	alt: false,
	...held,
})

/** The text key spelled so. */
const text = (keys: string) => {
	const found = TEXT_KEYS.find((each) => each.keys === keys)
	if (found === undefined) {
		throw new Error(`no text key ${keys}`)
	}
	return found
}

const inLayers = (name: string) =>
	Locator.inside(
		HtmlLocator.role("region", { name: "Layers" }),
		HtmlLocator.role("button", { name }),
	)

const current = (name: string) =>
	HtmlLocator.role("button", { name }).pipe(Locator.and(Locator.attr("aria-current", "page")))

const frameAt = (layer: string, place: string) => ({
	id: `add-${layer}`,
	_tag: "AddLayer" as const,
	layer,
	kind: "frame" as const,
	home: { page: FIRST_PAGE },
	place,
	name: layer,
})

const textAt = (layer: string, place: string) => ({
	id: `add-${layer}`,
	_tag: "AddLayer" as const,
	layer,
	kind: "text" as const,
	home: { parent: "card" },
	place,
	content: layer,
})

const key = (type: string, code: string, metaKey = false) => ({
	type,
	code,
	metaKey,
	ctrlKey: false,
})

describe("a design's keys", () => {
	it("lists each key once, in the frame's spelling", () => {
		const keys = DESIGN_KEYS.map((each) => each.keys)
		assert.strictEqual(new Set(keys).size, keys.length)
		for (const each of keys) {
			// pressed together with "+", lower case, and never "++": the list splits on "+"
			assert.match(
				each,
				/^(?:(?:mod|shift|alt)\+)*(?:[a-z0-9]|f2|[=\-[\].,\\/']|backspace|escape|enter|tab|pageup|pagedown|left|right|up|down)$/u,
			)
		}
	})

	it("leaves the tools' letters to the page on a layer's row, and answers the canvas's keys there", () => {
		for (const [key, code] of [
			["f", "KeyF"],
			["t", "KeyT"],
			["r", "KeyR"],
			["o", "KeyO"],
			["s", "KeyS"],
		] as const) {
			assert.isFalse(heardOnRow(press(key, code)), key)
		}
		assert.isTrue(heardOnRow(press("Backspace", "Backspace")))
		assert.isTrue(heardOnRow(press("A", "KeyA", { shift: true })))
		assert.isTrue(heardOnRow(press("5", "Digit5")))
		assert.isFalse(heardOnRow(press("q", "KeyQ")))
		// in the list Tab goes to the next control, and Page Down scrolls
		assert.isFalse(heardOnRow(press("Tab", "Tab")))
		assert.isFalse(heardOnRow(press("PageDown", "PageDown")))
	})

	it("sets text styles by their keys, from what the layer keeps and what it is drawn with", () => {
		// matched by the key's place: Shift turns "." into ">", alt turns letters into others
		assert.strictEqual(actionOf(press("i", "KeyI", { mod: true })), "textStyle")
		assert.strictEqual(actionOf(press("u", "KeyU", { mod: true })), "textStyle")
		assert.strictEqual(actionOf(press(">", "Period", { mod: true, shift: true })), "textStyle")
		assert.strictEqual(actionOf(press("<", "Comma", { mod: true, shift: true })), "textStyle")
		for (const code of ["KeyL", "KeyT", "KeyR"]) {
			assert.strictEqual(actionOf(press("¬", code, { mod: true, alt: true })), "textStyle", code)
		}
		assert.strictEqual(actionOf(press("≥", "Period", { alt: true })), "textStyle")
		assert.strictEqual(actionOf(press("˘", "Period", { shift: true, alt: true })), "textStyle")
		assert.isUndefined(actionOf(press(".", "Period")))
		// what is kept, what is drawn, what the key sets: null takes the kept style away
		const rows: ReadonlyArray<
			readonly [string, string | undefined, string | undefined, string | null | undefined]
		> = [
			["mod+i", undefined, "normal", "italic"],
			["mod+i", "italic", "italic", null],
			// drawn italic by its frame, kept nothing: upright needs its own word
			["mod+i", undefined, "italic", "normal"],
			["mod+u", undefined, "none", "underline"],
			["mod+u", "underline", "underline", null],
			["mod+alt+t", undefined, "left", "center"],
			["mod+alt+t", "center", "center", undefined],
			["mod+alt+l", "center", "center", "left"],
			// a pixel either way, from what is kept in pixels, else what is drawn, else 16
			["mod+shift+.", "24px", "24px", "25px"],
			["mod+shift+,", undefined, "20px", "19px"],
			["mod+shift+.", "1.5rem", "24px", "25px"],
			["mod+shift+.", undefined, undefined, "17px"],
			["mod+shift+,", "1px", "1px", "1px"],
			["mod+alt+j", undefined, "left", "justify"],
			["mod+shift+x", "underline", "underline", "line-through"],
			["mod+shift+x", "line-through", "line-through", null],
			// a hundred either way, from a word for a weight too, and no further than CSS goes
			["mod+alt+.", undefined, "400", "500"],
			["mod+alt+,", "bold", "700", "600"],
			["mod+alt+.", "900", "900", "900"],
			// a share of the letters' size unless it is kept, or drawn, in pixels
			["shift+alt+.", undefined, undefined, "1.3"],
			["shift+alt+,", "1.5", "24px", "1.4"],
			["shift+alt+.", "24px", "24px", "25px"],
			["alt+.", undefined, undefined, "0.01em"],
			["alt+,", "-0.02em", "-0.32px", "-0.03em"],
			["alt+.", "0.5px", "0.5px", "0.6px"],
		]
		for (const [keys, stored, computed, set] of rows) {
			assert.strictEqual(
				textStyled(text(keys), stored, computed),
				set,
				`${keys} ${stored} ${computed}`,
			)
		}
	})

	it("adds and removes flex, and wraps in a frame, by their keys; mod+G groups, as its Shift is the way back", () => {
		assert.strictEqual(actionOf(press("A", "KeyA", { shift: true })), "addFlex")
		assert.strictEqual(actionOf(press("Å", "KeyA", { shift: true, alt: true })), "removeFlex")
		assert.strictEqual(actionOf(press("©", "KeyG", { mod: true, alt: true })), "wrap")
		assert.strictEqual(actionOf(press("F", "KeyF", { shift: true })), "wrap")
		// SEEN by a newcomer who knows the reference: ⌘G did nothing, while ⇧⌘G took a frame apart
		assert.strictEqual(actionOf(press("g", "KeyG", { mod: true })), "wrap")
		// a frame a component, or not: Mod+Alt+K, whatever the layout makes of the letter
		assert.strictEqual(actionOf(press("˚", "KeyK", { mod: true, alt: true })), "toggleComponent")
		assert.isUndefined(actionOf(press("k", "KeyK", { mod: true })))
		assert.strictEqual(actionOf(press("G", "KeyG", { mod: true, shift: true })), "ungroup")
		assert.isUndefined(actionOf(press("g", "KeyG")))
	})

	it("aligns with alt and a letter, and sets opacity by a digit", () => {
		// on a Mac, alt changes the letter: matched by where the key is
		for (const code of ["KeyA", "KeyD", "KeyW", "KeyS", "KeyH", "KeyV"]) {
			assert.strictEqual(actionOf(press("å", code, { alt: true })), "align", code)
		}
		assert.strictEqual(actionOf(press("5", "Digit5")), "opacity")
		assert.strictEqual(actionOf(press("0", "Digit0")), "opacity")
		// shift+1 is fitting, not an opacity
		assert.strictEqual(actionOf(press("!", "Digit1", { shift: true })), "fitAll")
		assert.strictEqual(actionOf(press("a", "KeyA")), "addFrame")
	})

	it("nudges with the arrows, with or without shift", () => {
		assert.strictEqual(actionOf(press("ArrowLeft", "ArrowLeft")), "nudgeLeft")
		assert.strictEqual(actionOf(press("ArrowDown", "ArrowDown", { shift: true })), "nudgeDown")
		// with ⌘ they size it instead
		assert.strictEqual(actionOf(press("ArrowUp", "ArrowUp", { mod: true })), "shorter")
		assert.strictEqual(
			actionOf(press("ArrowRight", "ArrowRight", { mod: true, shift: true })),
			"wider",
		)
		assert.isUndefined(actionOf(press("ArrowUp", "ArrowUp", { alt: true })))
	})

	it("zooms with = and -, alone or with the zoom's own modifier, and to 100% with shift+0", () => {
		assert.strictEqual(actionOf(press("=", "Equal")), "zoomIn")
		assert.strictEqual(actionOf(press("+", "Equal", { shift: true })), "zoomIn")
		assert.strictEqual(actionOf(press("-", "Minus")), "zoomOut")
		assert.strictEqual(actionOf(press(")", "Digit0", { shift: true })), "zoomReset")
	})

	it("a digit sets opacity, or zooms for who chose that, and then never sets opacity", () => {
		assert.strictEqual(askedBy(press("1", "Digit1"), false), "opacity")
		assert.strictEqual(askedBy(press("0", "Digit0"), true), "zoomReset")
		assert.strictEqual(askedBy(press("1", "Digit1"), true), "fitAll")
		assert.strictEqual(askedBy(press("2", "Digit2"), true), "fitSelected")
		assert.isUndefined(askedBy(press("5", "Digit5"), true))
		assert.strictEqual(askedBy(press("f", "KeyF"), true), "addFrame")
	})

	it("Space or Z does something only while held, one at a time, and the undo key holds nothing", () => {
		assert.strictEqual(heldAfter(null, key("keydown", "Space")), "carry")
		assert.strictEqual(heldAfter("carry", key("keydown", "KeyZ")), "zoom")
		// Space let go while Z is held leaves Z's
		assert.strictEqual(heldAfter("zoom", key("keyup", "Space")), "zoom")
		assert.isNull(heldAfter("zoom", key("keyup", "KeyZ")))
		assert.isNull(heldAfter(null, key("keydown", "KeyZ", true)))
		assert.strictEqual(heldAfter("carry", key("keydown", "KeyA")), "carry")
	})

	it("asks for what the list says, and only with the modifiers it names", () => {
		assert.strictEqual(actionOf(press("g", "KeyG", { mod: true, alt: true })), "wrap")
		assert.strictEqual(actionOf(press("G", "KeyG", { mod: true, shift: true })), "ungroup")
		// on a Mac, alt changes the letter: matched by where the key is
		assert.strictEqual(actionOf(press("©", "KeyC", { mod: true, alt: true })), "copyStyles")
		assert.strictEqual(actionOf(press("®", "KeyR", { alt: true })), "copyReact")
		assert.strictEqual(actionOf(press("†", "KeyT", { alt: true })), "copyTailwind")
		assert.strictEqual(actionOf(press("C", "KeyC", { mod: true, shift: true })), "copyPng")
		assert.strictEqual(actionOf(press("E", "KeyE", { mod: true, shift: true })), "toExport")
		assert.strictEqual(actionOf(press("Backspace", "Backspace")), "delete")
		assert.strictEqual(actionOf(press("!", "Digit1", { shift: true })), "fitAll")
		assert.strictEqual(actionOf(press("=", "Equal", { mod: true })), "zoomIn")
		// a plain copy is the browser's; Backspace with a modifier is not a delete
		assert.isUndefined(actionOf(press("c", "KeyC", { mod: true })))
		assert.isUndefined(actionOf(press("Backspace", "Backspace", { mod: true })))
		// a tool by its letter, and only alone: ⌘R is the browser's reload
		assert.strictEqual(actionOf(press("f", "KeyF")), "addFrame")
		assert.strictEqual(actionOf(press("t", "KeyT")), "addText")
		assert.strictEqual(actionOf(press("r", "KeyR")), "addBox")
		assert.strictEqual(actionOf(press("o", "KeyO")), "addEllipse")
		assert.strictEqual(actionOf(press("s", "KeyS")), "addShader")
		assert.strictEqual(actionOf(press("r", "KeyR", { mod: true })), "rename")
		assert.isUndefined(actionOf(press("o", "KeyO", { mod: true })))
		assert.strictEqual(actionOf(press("¬", "KeyL", { alt: true })), "foldAll")
		// locking one layer, and unlocking the whole page: told apart by alt
		assert.strictEqual(actionOf(press("L", "KeyL", { mod: true, shift: true })), "toggleLocked")
		assert.strictEqual(
			actionOf(press("Ò", "KeyL", { mod: true, shift: true, alt: true })),
			"unlockAll",
		)
		assert.isUndefined(actionOf(press("T", "KeyT", { shift: true })))
	})
})

/** A design's page in the app's frame, whose sidebar has ⌘B too. */
const Framed = Html.component({
	name: "Framed",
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
								AppShell(h, {
									key: "shell",
									props: { ownKeys: undefined, label: "Designs", title: "App" },
									onEmit: {},
									slots: {
										sidebar: h.nav.attrs({ "aria-label": "The list" }).children("list"),
										main: DesignPage(h, { key: "page", props: { id: "f" } }),
									},
								}),
							],
						}),
				}),
		}),
})

/** A design of one frame with two texts in it, one of them bold already. */
const twoTexts = () =>
	world((board) => {
		board.docs.create({ id: "f", kind: "design", title: "Home screen" }, person(BEA, 2), "k1")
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
				},
				{
					id: "o2",
					_tag: "AddLayer",
					layer: "plain",
					kind: "text",
					home: { parent: "card" },
					place: "i",
					content: "Plain words",
				},
				{
					id: "o3",
					_tag: "AddLayer",
					layer: "heavy",
					kind: "text",
					home: { parent: "card" },
					place: "p",
					content: "Heavy words",
					styles: { "font-weight": "700" },
				},
			],
			person(BEA, 4),
		)
	})

describe("⌘B on a design", () => {
	it("goes between regular and bold, from what is kept or else what is drawn", () => {
		for (const [stored, computed, set] of [
			[undefined, "400", "700"],
			[undefined, undefined, "700"],
			["500", "500", "700"],
			["700", "700", "400"],
			["600", "600", "400"],
			["bold", "700", "400"],
			// bold by its text style or its frame: regular needs its own word
			[undefined, "700", "400"],
			["400", "400", "700"],
		] as const) {
			assert.strictEqual(boldToggled(stored, computed), set, `${stored} ${computed}`)
		}
	})

	it("is listed, and is not the canvas's too, or one press would turn it over twice", () => {
		assert.isTrue(DESIGN_KEYS.some((each) => each.keys === "mod+b"))
		assert.isUndefined(actionOf(press("b", "KeyB", { mod: true })))
	})

	it("bolds the text picked and leaves the sidebar; with no text picked it is the sidebar's", async () => {
		const { board, layer } = twoTexts()
		const weight = (id: string) =>
			board.designs.edit("f", 0, [], person(BEA, 9)).layers.find((each) => each.id === id)?.styles[
				"font-weight"
			]
		const hide = HtmlLocator.role("button", { name: "Hide designs" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Framed, {})
			const bold = page
				.press("b", { code: "KeyB", meta: true })
				.pipe(Effect.andThen(TestHost.settle))
			yield* page.click(inLayers("Plain words"))
			yield* bold
			assert.strictEqual(weight("plain"), "700")
			yield* page.expect(hide).toExist()
			yield* bold
			assert.strictEqual(weight("plain"), "400")
			yield* page.expect(hide).toExist()
			// two picked, one bold already: both end up bold
			yield* page.mounted(Track, { _tag: "PressedLayer", layer: "heavy", shift: true })
			yield* bold
			assert.deepStrictEqual([weight("plain"), weight("heavy")], ["700", "700"])
			// a frame alone is no text: the key is the sidebar's
			yield* page.click(inLayers("Card"))
			yield* bold
			yield* page.expect(hide).toBeAbsent()
			assert.deepStrictEqual([weight("plain"), weight("heavy")], ["700", "700"])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

/** A page with two frames on it, the first holding two texts, and a second page. */
const twoFrames = () =>
	world((board) => {
		board.docs.create({ id: "f", kind: "design", title: "Home screen" }, person(BEA, 2), "k1")
		board.designs.edit(
			"f",
			0,
			[
				frameAt("card", "i"),
				frameAt("other", "p"),
				textAt("one", "i"),
				textAt("two", "p"),
				{ id: "page", _tag: "AddPage", page: "second", name: "Second", place: "z" },
			],
			person(BEA, 4),
		)
	})

describe("going through the layers by the keyboard", () => {
	it("goes in, along, out, to the others, from frame to frame and from page to page", async () => {
		const { layer } = twoFrames()
		const canvas = HtmlLocator.role("application", { name: "Canvas" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Framed, {})
			const on = (key: string, code: string, held: Partial<Pressed> = {}) =>
				page
					.mounted(Track, { _tag: "PressedStageKey", ...press(key, code, held) })
					.pipe(Effect.andThen(TestHost.settle))
			const picked = (selected: string | false, also: string | false = false) =>
				Effect.gen(function* () {
					yield* page.expect(canvas).toHaveAttribute("data-selected", selected)
					yield* page.expect(canvas).toHaveAttribute("data-also", also)
				})
			yield* on("n", "KeyN")
			yield* picked("card")
			yield* on("n", "KeyN")
			yield* picked("other")
			// around the end, and back
			yield* on("n", "KeyN")
			yield* picked("card")
			yield* on("N", "KeyN", { shift: true })
			yield* picked("other")
			yield* on("Tab", "Tab")
			yield* picked("card")
			yield* on("Enter", "Enter")
			yield* picked("one", "two")
			yield* on("\\", "Backslash")
			yield* picked("card")
			yield* on("Enter", "Enter")
			yield* on("Enter", "Enter", { shift: true })
			yield* picked("card")
			yield* page.mounted(Track, { _tag: "PressedLayer", layer: "one", shift: false })
			yield* on("Tab", "Tab")
			yield* picked("two")
			yield* on("Tab", "Tab", { shift: true })
			yield* picked("one")
			yield* on("A", "KeyA", { mod: true, shift: true })
			yield* picked("two")
			// Escape a level at a time; with shift, all the way
			yield* on("Escape", "Escape")
			yield* picked("card")
			yield* on("Escape", "Escape")
			yield* picked(false)
			yield* page.mounted(Track, { _tag: "PressedLayer", layer: "one", shift: false })
			yield* on("Escape", "Escape", { shift: true })
			yield* picked(false)
			yield* on("PageDown", "PageDown")
			yield* page.expect(current("Second")).toExist()
			yield* on("PageDown", "PageDown")
			yield* page.expect(current("Second")).toExist()
			yield* on("PageUp", "PageUp")
			yield* page.expect(current("Second")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("steps past locked frames on the way out, leaving nothing picked if there is no other frame", async () => {
		const { board, layer } = twoFrames()
		board.designs.edit(
			"f",
			0,
			[{ id: "nest", _tag: "MoveLayer", layer: "card", home: { parent: "other" }, place: "i" }],
			person(BEA, 5),
		)
		const canvas = HtmlLocator.role("application", { name: "Canvas" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Framed, {})
			const leave = (key: Pressed) =>
				Effect.gen(function* () {
					yield* page.mounted(Track, { _tag: "PressedLayer", layer: "one", shift: false })
					yield* page.mounted(Track, { _tag: "PressedStageKey", ...key })
				})
			yield* page.click(inLayers("Lock card"))
			yield* leave(press("Enter", "Enter", { shift: true }))
			yield* page.expect(canvas).toHaveAttribute("data-selected", "other")
			yield* leave(press("\\", "Backslash"))
			yield* page.expect(canvas).toHaveAttribute("data-selected", "other")
			yield* page.click(inLayers("Lock other"))
			yield* leave(press("Escape", "Escape"))
			yield* page.expect(canvas).toHaveAttribute("data-selected", false)
			yield* page.click(inLayers("card"))
			yield* page.expect(canvas).toHaveAttribute("data-selected", "card")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("opens a text to be written in on Enter", async () => {
		const { layer } = twoFrames()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Framed, {})
			yield* page.mounted(Track, { _tag: "PressedLayer", layer: "one", shift: false })
			yield* page.mounted(Track, { _tag: "PressedStageKey", ...press("Enter", "Enter") })
			yield* page.expect(Locator.attr("contenteditable", "plaintext-only")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("makes the frame picked a component on Mod+Alt+K, and a plain frame again on the same", async () => {
		const { layer } = twoFrames()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Framed, {})
			const instance = HtmlLocator.role("button", { name: "Create instance" })
			yield* page.mounted(Track, { _tag: "PressedLayer", layer: "card", shift: false })
			yield* page.expect(instance).toBeAbsent()
			const toggle = { ...press("˚", "KeyK", { mod: true, alt: true }) }
			yield* page.mounted(Track, { _tag: "PressedStageKey", ...toggle })
			yield* page.expect(instance).toExist()
			yield* page.mounted(Track, { _tag: "PressedStageKey", ...toggle })
			yield* page.expect(instance).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("shows the rulers on Shift+R, and takes them away on the same", async () => {
		assert.strictEqual(actionOf(press("R", "KeyR", { shift: true })), "toggleRulers")
		const { layer } = twoFrames()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Framed, {})
			yield* page.mounted(Track, { _tag: "Viewed", width: 1000, height: 800, all: null })
			const rulers = Locator.attr("data-rulers", "20")
			yield* page.expect(rulers).toBeAbsent()
			const toggle = { ...press("R", "KeyR", { shift: true }) }
			yield* page.mounted(Track, { _tag: "PressedStageKey", ...toggle })
			yield* page.expect(rulers).toExist()
			// labelled where the canvas is: 0 at the camera's own origin, in both rulers
			yield* page.expect(Locator.text("100", { exact: true })).toExist()
			yield* page.mounted(Track, { _tag: "PressedStageKey", ...toggle })
			yield* page.expect(rulers).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("makes a guide where one is dragged out of a ruler, moves it, and takes it away over a ruler", async () => {
		const { layer } = twoFrames()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Framed, {})
			yield* page.mounted(Track, { _tag: "Viewed", width: 1000, height: 800, all: null })
			yield* page.mounted(Track, {
				_tag: "PressedStageKey",
				...press("R", "KeyR", { shift: true }),
			})
			const guide = Locator.attr("data-guide", "")
			yield* page.expect(guide).toBeAbsent()
			// a drag out of the left ruler, let go 150 pixels in, stands a vertical guide
			const left = Locator.attr("data-ruler", "left")
			yield* page.mounted(left, GuideDrag, { axis: "x", was: null, local: 150, live: true })
			yield* page.expect(guide).toExist()
			yield* page.mounted(left, GuideDrag, { axis: "x", was: null, local: 150, live: false })
			yield* TestHost.settle
			// 150 pixels in is where the page is at 86, as the stage first frames it, at the same zoom
			yield* page.expect(guide).toHaveAttribute("data-was", "86")
			// the stage is told where it stands, in its own pixels, for what is carried to meet
			const canvas = HtmlLocator.role("application", { name: "Canvas" })
			yield* page.expect(canvas).toHaveAttribute("data-snap-guides", '{"xs":[150],"ys":[]}')
			// dragged by hand it is moved...
			yield* page.mounted(guide, GuideDrag, { axis: "x", was: 86, local: 250, live: false })
			yield* TestHost.settle
			yield* page.expect(guide).toHaveAttribute("data-was", "186")
			// ...and let go over a ruler it is gone
			yield* page.mounted(guide, GuideDrag, { axis: "x", was: 186, local: null, live: false })
			yield* TestHost.settle
			yield* page.expect(guide).toBeAbsent()
			yield* page.expect(canvas).toHaveAttribute("data-snap-guides", '{"xs":[],"ys":[]}')
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("looks elsewhere only for what is not in view", () => {
		const view = { width: 1000, height: 800 }
		const camera = { x: 10, y: 20, zoom: 2 }
		assert.deepStrictEqual(inView(camera, view, { x: 0, y: 0, width: 1000, height: 10 }), camera)
		// off to the right: its middle in the middle, at the same zoom
		assert.deepStrictEqual(inView(camera, view, { x: 1400, y: 0, width: 200, height: 10 }), {
			x: 510,
			y: 20,
			zoom: 2,
		})
		// larger than the stage: its start at the edge
		assert.deepStrictEqual(inView(camera, view, { x: 448, y: 0, width: 3000, height: 10 }), {
			x: 210,
			y: 20,
			zoom: 2,
		})
	})
})
