import { pagesOf } from "@kira/board/Canvas"
import { drawingSrc } from "@kira/board/CanvasHtml"
import { actorOf } from "@kira/board/Bots"
import { NOT_A_COLOUR } from "@kira/board/ColourText"
import { NOT_A_SIZE } from "@kira/board/StyleValues"
import { person } from "@kira/board/Values"
import { Clock, Deferred, Effect, Layer } from "effect"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it, vi } from "vitest"
import { NameVersion } from "../src/kira/Designs.ts"
import { anchors, nudged } from "../src/design/DesignPage.ts"
import { INSPECTOR_SAYS } from "../src/design/Inspector.ts"
import { colourFault, NOT_COLOUR_DRAWN, typedColour } from "../src/design/InspectorColor.ts"
import { SIZING_SAYS } from "../src/design/InspectorSizing.ts"
import { LINE_UP_SAYS } from "../src/design/InspectorLayout.ts"
import { computedOf } from "../src/design/Computed.ts"
import { earlierShown, PHONE_LOOKS, EMPTY_PASTE } from "../src/design/DesignPageRead.ts"
import { GradientBarTrack } from "../src/design/GradientBar.ts"
import { GradientPullTrack } from "../src/design/GradientHandles.ts"
import { ListDrag } from "../src/design/ListDrag.ts"
import { Scrub } from "../src/design/Scrub.ts"
import { Track } from "../src/design/StageTrack.ts"
import { TypeWords } from "../src/design/TypeWords.ts"
import { CopyLayerPng, ExportLayers } from "../src/kira/DesignExport.ts"
import type { ExportFile } from "../src/kira/DesignExport.ts"
import { FIRST_PAGE } from "@kira/board/Designs"
import { BEA } from "./world.ts"
import {
	File,
	seeded,
	read,
	topFrames,
	canvasText,
	four,
	corners,
	toolInBar,
	layerRow,
	row as pageRow,
	pageItem,
	region,
	fieldsIn,
} from "./designFile.ts"

// A design file's page on a real board, in parts of its own so the parts run side by side
// (designFile.ts has what they share).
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

	it("lets a phone switch design pages and comment without editing from the drawer", async () => {
		const { board, layer } = seeded()
		const add = HtmlLocator.role("button", { name: "Add a page" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(add)
			yield* page.expect(pageRow("Page 2")).toHaveAttribute("aria-current", "page")
			yield* page.mounted(Track, { _tag: "Viewed", width: 390, height: 844, all: null })
			yield* page.expect(add).toBeAbsent()
			yield* page.click(pageRow("Page 1"))
			yield* page.expect(pageRow("Page 1")).toHaveAttribute("aria-current", "page")
			yield* page.fire(pageRow("Page 1"), "dblclick")
			yield* page.expect(HtmlLocator.label("Rename page")).toBeAbsent()
			yield* page.keydown(pageRow("Page 1"), "F2")
			yield* page.expect(HtmlLocator.label("Rename page")).toBeAbsent()
			yield* page.fire(layerRow("Card"), "dblclick")
			yield* page.expect(HtmlLocator.label("Layer name")).toBeAbsent()
			yield* page
				.expect(HtmlLocator.role("button", { name: "Hide Card" }))
				.toHaveAttribute("disabled", "")
			yield* page.click(HtmlLocator.role("button", { name: "Comments" }))
			yield* page.expect(HtmlLocator.role("complementary", { name: "Comments" })).toExist()
			yield* page.mounted(Track, { _tag: "Viewed", width: 1000, height: 800, all: null })
			yield* page.click(add)
			yield* page.expect(pageRow("Page 3")).toHaveAttribute("aria-current", "page")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(pagesOf(board.designs.canvas("f")).length, 3)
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
			// a value no font size is, refused at the field in words that say what one is
			yield* page.change(HtmlLocator.label("Font size"), "url(javascript:alert(1))")
			yield* page
				.expect(Locator.text("A font size is a length of 0 or more", { exact: false }))
				.toExist()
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

	it("offers the selected layer as a page of HTML or an SVG beside its pictures", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Hello there" }))
			const format = HtmlLocator.role("combobox", { name: "Format" })
			const offered = (name: string) => Locator.inside(format, HtmlLocator.role("option", { name }))
			for (const name of ["PNG", "JPG", "SVG", "PDF", "HTML"]) {
				yield* page.expect(offered(name)).toExist()
			}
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
					return { pictures: [], behind: [] }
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
					return { pictures: [], behind: [] }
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
		const { layer, board } = seeded()
		const asked: Array<ExportFile> = []
		const saving = ExportLayers.toLayer(
			Effect.succeed(({ files }) =>
				Effect.sync(() => {
					asked.push(...files)
					return { pictures: [], behind: [] }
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
			const settings = () => read(board).find((layer) => layer.id === "card")?.exportSettings
			assert.isNull(settings())
			yield* page.click(HtmlLocator.role("button", { name: "Save settings" }))
			assert.include(settings() ?? "", "-small")
			const other = yield* HtmlPlay.make(File, {})
			yield* other.click(HtmlLocator.role("button", { name: "Card" }))
			yield* other
				.expect(HtmlLocator.role("textbox", { name: "Width in pixels 2" }))
				.toHaveAttribute("value", "160")
			yield* other
				.expect(HtmlLocator.role("textbox", { name: "Ending of the file's name 2" }))
				.toHaveAttribute("value", "-small")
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
						return { pictures: [], behind: [] }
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
					return { pictures: [], behind: [] }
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

	it("saves any layer as an SVG, and says what of it is a picture there", async () => {
		const { layer } = seeded()
		const saving = ExportLayers.toLayer(
			Effect.succeed(({ files }) =>
				Effect.sync(() => {
					const [file] = files
					return {
						pictures: file?.as === "svg" && file.markup === null ? ["Dial"] : [],
						behind: [],
					}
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
			yield* page.change(HtmlLocator.role("combobox", { name: "Format" }), "svg")
			yield* page.click(HtmlLocator.role("button", { name: "Export" }))
			yield* page
				.expect(Locator.text("Dial is a picture in the SVG, which can't draw it as shapes."))
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, saving)), Effect.runPromise)
	})

	it("offers the selected layer as code, and as an SVG once it is drawn", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			// what each copies is the board's layerReact and layerTailwind, tested there
			yield* page.expect(HtmlLocator.role("button", { name: "Copy as React" })).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Copy as Tailwind" })).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Copy as SVG" })).toBeDisabled()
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
				.toHaveAttribute("placeholder", "100")
			// one stored is shown as itself, not over by them: a percentage, as the field ends in %
			yield* page.change(HtmlLocator.label("Opacity", { exact: true }), "50%")
			yield* page
				.expect(HtmlLocator.label("Opacity", { exact: true }))
				.toHaveAttribute("value", "50")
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
			["card", null, "Opacity", "50", { opacity: "0.5" }],
			["card", null, "Opacity", "50%", { opacity: "0.5" }],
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

	// SEEN (KIR-1325): -50 and abc typed in W were written as the frame's width, the browser
	// dropped them and the frame went from the canvas, while W kept what was typed
	it("refuses a size that can't be drawn at W, in words, and keeps the one it had", async () => {
		const { board, layer } = seeded()
		const width = () => read(board).find((each) => each.id === "card")?.styles["width"]
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.change(HtmlLocator.label("Width"), "200")
			for (const typed of ["-50", "abc"]) {
				yield* page.change(HtmlLocator.label("Width"), typed)
				yield* page.expect(Locator.text(NOT_A_SIZE)).toExist()
				yield* page.expect(HtmlLocator.label("Width")).toHaveValue("200")
			}
			yield* page.change(HtmlLocator.label("Width"), "240")
			yield* page.expect(Locator.text(NOT_A_SIZE)).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(width(), "240px")
	})

	// SEEN (KIR-1394): -10 and abc typed in Font size were saved as the text's size, the browser
	// dropped them, and the field kept what was typed
	it("refuses a font size that can't be drawn, in words, and keeps the one it had", async () => {
		const { board, layer } = seeded()
		const size = () => read(board).find((each) => each.id === "title")?.styles["font-size"]
		const words =
			"A font size is a length of 0 or more, such as 16px or 1.25rem, or one of the design's tokens."
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.mounted(Track, { _tag: "PressedLayer", layer: "title", shift: false })
			for (const typed of ["-10", "abc"]) {
				yield* page.change(HtmlLocator.label("Font size"), typed)
				yield* page.expect(Locator.text(words)).toExist()
				yield* page.expect(HtmlLocator.label("Font size")).toHaveValue("20")
			}
			yield* page.change(HtmlLocator.label("Font size"), "24")
			yield* page.expect(Locator.text(words)).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(size(), "24px")
	})

	// SEEN on live: 6366f1 typed into a fill was refused, though the field shows #d4d4d8
	it("reads a hex typed without its # as the color it is, and leaves every other text as typed", () => {
		assert.strictEqual(typedColour("6366f1"), "#6366f1")
		assert.strictEqual(typedColour("  FFF "), "#FFF")
		assert.strictEqual(typedColour("12345678"), "#12345678")
		assert.strictEqual(typedColour("#6366f1"), "#6366f1")
		assert.strictEqual(typedColour("tomato"), "tomato")
		assert.strictEqual(typedColour("var(--ink)"), "var(--ink)")
		// five hex digits is no color, so it stays to be refused as typed
		assert.strictEqual(typedColour("12345"), "12345")
		assert.strictEqual(typedColour("banana"), "banana")
		assert.strictEqual(typedColour(""), "")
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
			// none yet: the panel says so, and asks for one
			yield* page
				.expect(Locator.text("No components yet. Make one from a frame (⌥⌘K), or ask your agent."))
				.toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.click(HtmlLocator.role("button", { name: "Make component" }))
			yield* page.expect(list).toExist()
			yield* page.expect(canvasText("Hello there")).toHaveCount(1)
			const insert = HtmlLocator.role("button", { name: "Insert Card" })
			yield* page.click(insert.pipe(Locator.inside(list)))
			yield* page.expect(canvasText("Hello there")).toHaveCount(2)
			yield* page.click(insert.pipe(Locator.inside(list)))
			yield* page.expect(canvasText("Hello there")).toHaveCount(3)
			// the count beside the name picks its instances together, as many as it says: not the component
			yield* page.click(
				HtmlLocator.role("button", { name: "Pick the 2 instances of Card" }).pipe(
					Locator.inside(list),
				),
			)
			yield* page.expect(HtmlLocator.label("Name")).toHaveAttribute("placeholder", "2 layers")
			// dragged from the panel and let go on the canvas, it is another instance, where it was let go
			yield* page.mounted(Track, { _tag: "Viewed", width: 1000, height: 800, all: null })
			yield* page.mounted(Track, {
				_tag: "DroppedComponent",
				component: "card",
				x: 600,
				y: 400,
				frame: null,
			})
			yield* page.expect(canvasText("Hello there")).toHaveCount(4)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const instances = read(board).filter((each) => each.master === "card" && !each.deleted)
		assert.strictEqual(instances.length, 3)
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
			// what it changed is given back by one press, which is there only while it holds a change
			yield* page.click(HtmlLocator.role("button", { name: "Reset instance" }))
			yield* page.expect(canvasText("Hello there")).toHaveCount(2)
			yield* page.expect(HtmlLocator.role("button", { name: "Reset instance" })).toBeAbsent()
			yield* page.change(HtmlLocator.label("Text"), "Hi again")
			yield* page.expect(canvasText("Hi again")).toExist()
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
			yield* page.fire(row("Card"), "click", {})
			yield* page.expect(row("Card")).toBeFocused()
			// down: the row under it, the text inside the card, is picked and takes the focus
			yield* page.keydown(row("Card"), "ArrowDown")
			yield* page.expect(row("Hello there")).toHaveAttribute("aria-pressed", "true")
			yield* page.expect(row("Card")).toHaveAttribute("aria-pressed", "false")
			yield* page.expect(row("Hello there")).toBeFocused()
			// the last row: down goes nowhere, and the key is not the canvas's
			yield* page.keydown(row("Hello there"), "ArrowDown")
			yield* page.expect(row("Hello there")).toHaveAttribute("aria-pressed", "true")
			yield* page.keydown(row("Hello there"), "ArrowUp")
			yield* page.expect(row("Card")).toHaveAttribute("aria-pressed", "true")
			yield* page.expect(row("Card")).toBeFocused()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("can step to the same row twice and keeps focus in Find when the row returns", async () => {
		const { layer } = seeded()
		const card = layerRow("Card")
		const text = layerRow("Hello there")
		const find = HtmlLocator.label("Find a layer")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			for (let turn = 0; turn < 2; turn++) {
				yield* page.click(card)
				yield* page.focus(card)
				yield* page.press("ArrowDown")
				yield* page.expect(text).toBeFocused()
			}
			yield* page.click(card)
			yield* page.focus(find)
			yield* page.type(find, "card")
			yield* page.expect(text).toBeAbsent()
			yield* page.type(find, "")
			yield* page.expect(text).toHaveAttribute("aria-pressed", "false")
			yield* page.expect(card).toHaveAttribute("aria-pressed", "true")
			yield* page.expect(find).toBeFocused()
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

	it("skips a default page name taken by a rename", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.fire(pageRow("Page 1"), "dblclick")
			yield* page.change(HtmlLocator.label("Rename page"), "Page 2")
			yield* page.expect(pageRow("Page 2")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Add a page" }))
			yield* TestHost.settle
			const pages = pagesOf(board.designs.canvas("f"))
			assert.deepStrictEqual(
				pages.map((each) => each.name),
				["Page 2", "Page 3"],
			)
			assert.strictEqual(new Set(pages.map((each) => each.id)).size, 2)
			yield* page.expect(pageRow("Page 3")).toHaveAttribute("aria-current", "page")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("skips a default page name still in use after deleting a middle page", async () => {
		const { board, layer } = seeded()
		const add = HtmlLocator.role("button", { name: "Add a page" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(add)
			yield* page.expect(pageRow("Page 2")).toExist()
			yield* page.click(add)
			yield* page.expect(pageRow("Page 3")).toExist()
			yield* page.fire(pageRow("Page 2"), "contextmenu", { clientX: 40, clientY: 40, button: 2 })
			yield* page.click(pageItem("Delete"))
			yield* page.expect(pageRow("Page 2")).toBeAbsent()
			yield* page.click(add)
			yield* TestHost.settle
			const pages = pagesOf(board.designs.canvas("f"))
			assert.deepStrictEqual(
				pages.map((each) => each.name),
				["Page 1", "Page 3", "Page 4"],
			)
			assert.strictEqual(new Set(pages.map((each) => each.id)).size, 3)
			yield* page.expect(pageRow("Page 4")).toHaveAttribute("aria-current", "page")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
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

	it("keeps the submitted version label fixed while it is being saved", async () => {
		const { layer } = seeded()
		const held = Deferred.makeUnsafe<void>()
		const saving = NameVersion.toLayer(Effect.succeed(() => Deferred.await(held)))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "File" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Save a version" }))
			const label = HtmlLocator.label("Label")
			yield* page.type(label, "First draft")
			yield* page.submit(label)
			yield* page.expect(label).toBeDisabled()
			yield* Deferred.succeed(held, undefined)
			yield* TestHost.settle
			yield* page.expect(Locator.text("Version saved: First draft")).toExist()
			yield* page.expect(label).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, saving)), Effect.runPromise)
	})

	it("saves the version shown under a label, lists it by that, alone if asked, and takes it off", async () => {
		const { board, layer } = seeded()
		board.designs.edit(
			"f",
			0,
			[{ id: "o5", _tag: "SetLayer", layer: "title", slot: "content", value: "Second words" }],
			person(BEA, 6),
		)
		const labels = () => board.designs.history("f").map(({ label }) => label)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "File" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Save a version" }))
			yield* page.type(HtmlLocator.label("Label"), "Shown on Tuesday")
			yield* page.submit(HtmlLocator.label("Label"))
			yield* page.expect(HtmlLocator.label("Label")).toBeAbsent()
			assert.deepStrictEqual(labels(), ["Shown on Tuesday", null])
			const versions = HtmlLocator.role("dialog", { name: "Versions" })
			yield* page.click(HtmlLocator.role("button", { name: "Versions 2" }))
			yield* page.expect(Locator.inside(versions, Locator.text("Shown on Tuesday"))).toExist()
			const back = Locator.inside(versions, HtmlLocator.role("button", { name: /^Bring back/ }))
			yield* page.expect(back).toExist()
			yield* page.click(HtmlLocator.role("checkbox", { name: "Labelled only" }))
			yield* page.expect(back).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Change the label Shown on Tuesday" }))
			yield* page.type(HtmlLocator.label("Label"), " ")
			yield* page.submit(HtmlLocator.label("Label"))
			yield* page.expect(HtmlLocator.label("Label")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(labels(), [null, null])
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
	it("lists what an instance changed of its component, and resets one part or all", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.click(HtmlLocator.role("button", { name: "Make component" }))
			yield* page.click(HtmlLocator.role("button", { name: "Create instance" }))
			yield* page.expect(Locator.text("Instance of Card")).toExist()
			// the instance's own words for the card's text: an override on the title part
			yield* page.change(HtmlLocator.label("Text"), "Hi again")
			yield* page.expect(canvasText("Hi again")).toExist()
			// the changes are listed, and the cross takes the words back
			yield* page.expect(Locator.text("words")).toExist()
			const overrides = HtmlLocator.role("region", { name: "Overrides" })
			// the part is named as the layers panel names it (a nameless text by its words), not by its id
			yield* page.expect(Locator.inside(overrides, Locator.text("Hello there"))).toExist()
			yield* page.click(
				Locator.inside(overrides, HtmlLocator.role("button", { name: "Reset Hello there" })),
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
	it("picks a part of an instance, styles it as an override, and refuses to rename it", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.click(HtmlLocator.role("button", { name: "Make component" }))
			yield* page.click(HtmlLocator.role("button", { name: "Create instance" }))
			const use = read(board).find((each) => each.master === "card")?.id
			assert.isDefined(use)
			// the part is picked straight, as a click in the list would: the drawn row is there
			const drawnRow = Locator.inside(
				HtmlLocator.role("region", { name: "Layers" }),
				Locator.attr("data-row", `${use}~title`),
			)
			yield* page.expect(drawnRow).toExist()
			yield* page.fire(drawnRow, "click")
			// the inspector shows the part: its words field is here, and the aside says what
			// instance draws it (data-part, asserted after the edit below)
			yield* page.expect(HtmlLocator.label("Text")).toExist()
			// renaming a part is not its own to do: the words say so, and nothing changed
			yield* page.fire(drawnRow, "dblclick")
			const name = HtmlLocator.role("textbox", { name: "Layer name" })
			yield* page.expect(name).toExist()
			yield* page.change(name, "Mine")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		// the rename did not land: the component's own text keeps its name and its words
		assert.strictEqual(read(board).find((each) => each.id === "title")?.name, "")
		assert.strictEqual(read(board).find((each) => each.id === "title")?.content, "Hello there")
	}, 30_000)
	it("stopping a component asks first, and on a yes detaches its instances and stops it", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.click(HtmlLocator.role("button", { name: "Make component" }))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		board.designs.change(
			"f",
			[
				{
					_tag: "AddLayer",
					id: "inst",
					layer: "use",
					kind: "frame",
					home: { page: FIRST_PAGE },
					place: "u",
				},
				{ _tag: "SetLayer", id: "inst-master", layer: "use", slot: "master", value: "card" },
			],
			person(BEA, 21),
			"k-stop",
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.click(HtmlLocator.role("button", { name: "Stop being a component" }))
			// asked about first: nothing has changed yet
			const confirm = HtmlLocator.role("button", { name: "Detach them and stop" })
			yield* page.expect(confirm).toExist()
			yield* page.click(confirm)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const after = read(board)
		assert.strictEqual(after.find((each) => each.id === "card")?.component, false)
		assert.strictEqual(after.find((each) => each.id === "use")?.master, null)
	}, 30_000)
	// SEEN (KIR-1274): Backspace on a component left its instance an empty frame drawing nothing
	it("deleting a component detaches its instances first, so each keeps what it drew", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.click(HtmlLocator.role("button", { name: "Make component" }))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		board.designs.change(
			"f",
			[
				{
					_tag: "AddLayer",
					id: "inst",
					layer: "use",
					kind: "frame",
					home: { page: FIRST_PAGE },
					place: "u",
				},
				{ _tag: "SetLayer", id: "inst-master", layer: "use", slot: "master", value: "card" },
			],
			person(BEA, 21),
			"k-delete",
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.keydown(HtmlLocator.role("application", { name: "Canvas" }), "Backspace")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const after = read(board)
		assert.isUndefined(after.find((each) => each.id === "card"))
		assert.strictEqual(after.find((each) => each.id === "use")?.master, null)
		assert.include(
			after.filter((each) => each.kind === "text").map((each) => each.content),
			"Hello there",
		)
		assert.isTrue(
			after.some((each) => each.content === "Hello there" && each.parent !== "card"),
			"the instance holds the words its component drew",
		)
	}, 30_000)
	it("shows a component's props on its instance, and the panel counts and picks them", async () => {
		const { board, layer } = seeded()
		// the card becomes a component whose Title text is a prop, then an instance is made
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.click(HtmlLocator.role("button", { name: "Make component" }))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		// the component is given a Text prop bound to its own text, and an instance is made:
		// the definitions whole, the way the door writes them
		board.designs.change(
			"f",
			[
				{
					_tag: "SetLayer",
					id: "defs",
					layer: "card",
					slot: "props",
					value: JSON.stringify([
						{ _tag: "Text", id: "prop-title", name: "Title", layer: "title" },
					]),
				},
				{
					_tag: "AddLayer",
					id: "inst",
					layer: "use",
					kind: "frame",
					home: { page: FIRST_PAGE },
					place: "u",
					styles: { "background-color": "#fff" },
				},
				{ _tag: "SetLayer", id: "inst-master", layer: "use", slot: "master", value: "card" },
			],
			person(BEA, 21),
			"k-props",
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			// the instance is picked: its props are here, one control each, in order
			yield* page.mounted(Track, { _tag: "PressedLayer", layer: "use", shift: false })
			yield* page.expect(HtmlLocator.label("Title")).toExist()
			// a value set on the instance is its component's prop held, and the canvas shows it
			yield* page.change(HtmlLocator.label("Title"), "Changed")
			yield* page.expect(canvasText("Changed")).toExist()
			yield* page.mounted(Track, { _tag: "PressedDuplicate" })
			yield* page.expect(canvasText("Changed")).toHaveCount(2)
			yield* page.click(HtmlLocator.role("button", { name: "Create another" }))
			yield* page.expect(canvasText("Changed")).toHaveCount(3)
			yield* page.change(HtmlLocator.label("Title"), "Copy only")
			yield* page.expect(canvasText("Changed")).toHaveCount(2)
			yield* page.expect(canvasText("Copy only")).toExist()
			yield* page.press("z", { code: "KeyZ", meta: true })
			yield* page.expect(canvasText("Changed")).toHaveCount(3)
			yield* page.press("z", { code: "KeyZ", meta: true })
			yield* page.expect(canvasText("Changed")).toHaveCount(2)
			yield* page.press("z", { code: "KeyZ", meta: true, shift: true })
			yield* page.expect(canvasText("Changed")).toHaveCount(3)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const use = read(board).find((each) => each.master === "card")
		const value = use?.given?.["prop-title"] ?? null
		assert.strictEqual(value, "Changed")
	}, 30_000)

	// SEEN (KIR-1249): the component's Props row named the text its words prop drives by the
	// layer's id, where Layers names a nameless text by its words
	it("names the text a words prop drives as Layers does, by its words when it has no name", async () => {
		const { board, layer } = seeded()
		board.designs.change(
			"f",
			[
				{ _tag: "SetLayer", id: "made", layer: "card", slot: "component", value: "1" },
				{
					_tag: "SetLayer",
					id: "defs",
					layer: "card",
					slot: "props",
					value: JSON.stringify([
						{ _tag: "Text", id: "prop-title", name: "Title", layer: "title" },
					]),
				},
			],
			person(BEA, 21),
			"k-props",
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.mounted(Track, { _tag: "PressedLayer", layer: "card", shift: false })
			yield* page.expect(Locator.attr("title", "Pick Hello there")).toHaveText("Hello there")
			yield* page.expect(Locator.attr("title", "Pick title")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	}, 30_000)

	// SEEN (KIR-1264): a component's Props sat flush on the panel's edge with no line under it,
	// while Layer below was inset 12 and ended with a line
	it("lays out a component's props as every other section, inset with a line below", async () => {
		const { board, layer } = seeded()
		board.designs.change(
			"f",
			[
				{ _tag: "SetLayer", id: "made", layer: "card", slot: "component", value: "1" },
				{
					_tag: "SetLayer",
					id: "defs",
					layer: "card",
					slot: "props",
					value: JSON.stringify([
						{ _tag: "Text", id: "prop-title", name: "Title", layer: "title" },
					]),
				},
			],
			person(BEA, 21),
			"k-props",
		)
		const classOf = (root: Locator.Node, name: string) =>
			Locator.elements(root).find((node) => node.attrs?.["aria-label"] === name)?.attrs?.["class"]
		/** the section named, while it is laid out as the Layer section is */
		const asLayer = (name: string) =>
			Locator.make(`${name}, laid out as Layer`, (root) =>
				Locator.elements(root).filter(
					(node) =>
						node.attrs?.["aria-label"] === name &&
						node.attrs["class"] !== undefined &&
						node.attrs["class"] === classOf(root, "Layer"),
				),
			)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.mounted(Track, { _tag: "PressedLayer", layer: "card", shift: false })
			yield* page.expect(HtmlLocator.role("region", { name: "Props editor" })).toExist()
			yield* page.expect(asLayer("Props editor")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	}, 30_000)

	// SEEN (KIR-1326): 50 typed into Opacity was written opacity: 50 and drawn fully opaque; a
	// layer at 0.5 showed 0.5 under a hint of 100%; 150 and -5 were written as typed
	it("reads and takes Opacity as a percentage, kept between 0 and 100", async () => {
		const { board, layer } = seeded()
		const opacity = () => read(board).find((each) => each.id === "card")?.styles["opacity"]
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.change(HtmlLocator.label("Opacity"), "50")
			yield* page.expect(HtmlLocator.label("Opacity")).toHaveValue("50")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(opacity(), "0.5")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.change(HtmlLocator.label("Opacity"), "150")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(opacity(), "1")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.change(HtmlLocator.label("Opacity"), "-5")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(opacity(), "0")
	}, 30_000)
})
