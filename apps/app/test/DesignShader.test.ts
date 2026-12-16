import { fromHtml, layerHtml } from "@kira/board/CanvasHtml"
import { FIRST_PAGE } from "@kira/board/Designs"
import { EFFECTS, FIRST_SHADER, shaderIn, shaderText } from "@kira/board/Shader"
import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { DesignPage } from "../src/design/DesignPage.ts"
import { withShots } from "../src/design/Export.ts"
import { carried, solidOf } from "../src/design/InspectorShader.ts"
import { densityOf, partsOf, sourceOf } from "../src/design/Shades.ts"
import { UNKNOWN_KIND } from "../src/design/Stage.ts"
import { Track } from "../src/design/StageTrack.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { ariaShortcut } from "../src/ui/uicontext/components/Menu.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A shader layer on a design's page: added, set, and saved. What it paints needs a graphics card,
// which a test has none of.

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
						// the app's toaster, as a design's page is drawn in the app
						Toaster(h, { children: [DesignPage(h, { key: "page", props: { id: "f" } })] }),
				}),
		}),
})

const seeded = () =>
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
			],
			person(BEA, 4),
		)
	})

describe("a shader on a design", () => {
	it("is added by its key, and set in the inspector", async () => {
		const { board, layer } = seeded()
		const held = () =>
			board.designs.edit("f", 0, [], person(BEA, 5)).layers.find((each) => each.kind === "shader")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.press("s")
			yield* page.press("s")
			yield* page.expect(HtmlLocator.label("Effect")).toExist()
			assert.deepStrictEqual(shaderIn(held()?.content ?? ""), FIRST_SHADER)
			yield* page.change(HtmlLocator.label("Effect"), "waves")
			assert.strictEqual(shaderIn(held()?.content ?? "")?.effect, "waves")
			yield* page.change(HtmlLocator.label("Color 1"), "rgb(255, 0, 0)")
			assert.strictEqual(shaderIn(held()?.content ?? "")?.colors[0], "#ff0000")
			yield* page.click(HtmlLocator.role("button", { name: "Remove color 4" }))
			assert.lengthOf(shaderIn(held()?.content ?? "")?.colors ?? [], 3)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("takes a color as a solid one, however it is written", () => {
		const tokens = [{ name: "brand", value: "#123456" }]
		assert.strictEqual(solidOf("#FFF", tokens), "#ffffff")
		assert.strictEqual(solidOf("#11223380", tokens), "#112233")
		assert.strictEqual(solidOf("var(--brand)", tokens), "#123456")
		assert.isUndefined(solidOf("nothing", tokens))
	})

	it("carries a color to another's place", () => {
		assert.deepStrictEqual(carried(["a", "b", "c"], 0, 2), ["b", "c", "a"])
		assert.deepStrictEqual(carried(["a", "b", "c"], 2, 0), ["c", "a", "b"])
		assert.deepStrictEqual(carried(["a", "b", "c"], 1, 1), ["a", "b", "c"])
	})

	it("is saved as a picture of it, or as its gradient where it can't be painted", () => {
		const { board } = seeded()
		board.designs.edit(
			"f",
			0,
			[
				{
					id: "o2",
					_tag: "AddLayer",
					layer: "glow",
					kind: "shader",
					home: { parent: "card" },
					place: "i",
					content: shaderText(FIRST_SHADER),
					styles: { width: "200px", height: "80.5px" },
				},
			],
			person(BEA, 5),
		)
		const canvas = board.designs.canvas("f")
		const glow = canvas.layers.get("glow")
		assert.isDefined(glow)
		const html = layerHtml(canvas, glow)
		const asked: Array<unknown> = []
		const shot = withShots(html, (content, size) => {
			asked.push([shaderIn(content), size])
			return "data:image/png;base64,AA"
		})
		assert.deepStrictEqual(asked, [[FIRST_SHADER, { width: 200, height: 80.5 }]])
		assert.include(shot, "background-image: url(&quot;data:image/png;base64,AA&quot;)")
		assert.notInclude(shot, "linear-gradient")
		assert.strictEqual(
			withShots(html, () => undefined),
			html,
		)
	})

	it("is a shader again when the saved file is read back, whether saved as its picture or as its gradient", () => {
		const { board } = seeded()
		board.designs.edit(
			"f",
			0,
			[
				{
					id: "o3",
					_tag: "AddLayer",
					layer: "glow",
					kind: "shader",
					home: { parent: "card" },
					place: "i",
					content: shaderText(FIRST_SHADER),
					styles: { width: "200px", height: "80px" },
				},
			],
			person(BEA, 5),
		)
		const canvas = board.designs.canvas("f")
		const glow = canvas.layers.get("glow")
		assert.isDefined(glow)
		const html = layerHtml(canvas, glow)
		const saved = [
			withShots(html, () => "data:image/png;base64,AA"),
			withShots(html, () => undefined),
		]
		for (const written of saved) {
			const read = fromHtml(written)
			assert.isObject(read)
			const [only] = typeof read === "string" ? [] : read.layers
			assert.strictEqual(only?.kind, "shader")
			assert.deepStrictEqual(shaderIn(only?.content ?? ""), FIRST_SHADER)
			// its size comes back, and the picture it was saved as is no fill of its own
			const styles = new Map(only?.styles ?? [])
			assert.strictEqual(styles.get("width"), "200px")
			assert.strictEqual(styles.get("height"), "80px")
			assert.isFalse(styles.has("background-image"))
			assert.deepStrictEqual([...styles.keys()].sort(), ["height", "width"])
		}
	})

	it("is painted as finely as it is seen, to a limit", () => {
		assert.strictEqual(densityOf(100, 100, 2), 2)
		assert.isBelow(densityOf(4000, 4000, 2), 0.5)
		assert.deepStrictEqual(partsOf("#ff0033"), [1, 0, 0.2])
		for (const effect of EFFECTS) {
			assert.include(sourceOf(effect), "vec3 paint(vec2 px, vec2 p)")
		}
	})
})

describe("a layer of a kind this page was not made to know", () => {
	// a page from before a deploy meets a design with a kind added after it was loaded
	it("is drawn as a box that says to reload, beside the rest, and the design still opens", async () => {
		const { board, sql, layer } = seeded()
		board.designs.edit(
			"f",
			0,
			[
				{
					id: "o9",
					_tag: "AddLayer",
					layer: "glow",
					kind: "text",
					home: { parent: "card" },
					place: "j",
					name: "Glow",
					content: "x",
				},
			],
			person(BEA, 6),
		)
		sql.run(
			"UPDATE design_layers SET kind = ?, content = ? WHERE file = ? AND layer = ?",
			"hologram",
			"{}",
			"f",
			"glow",
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			// the design opened: its other layer is there, and the new kind is a box that says so
			yield* page.expect(HtmlLocator.role("button", { name: "Card" })).toExist()
			yield* page.expect(Locator.text(UNKNOWN_KIND)).toExist()
			// it is in the list of layers too, by its name
			yield* page.expect(HtmlLocator.role("button", { name: "Glow" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("a design's File menu on a phone", () => {
	// SEEN in the walk at 390: the menu offered panels to hide, a nudge setting and a key for zoom,
	// none of which a phone has
	const menuOn = (width: number) =>
		Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(HtmlLocator.role("button", { name: "Card" })).toExist()
			yield* page.mounted(Track, { _tag: "Viewed", width, height: 800, all: null })
			yield* page.click(HtmlLocator.role("button", { name: "File" }))
			return page
		})

	it("holds only what a phone can use: to save, and the bots' motion", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* menuOn(390)
			yield* page.expect(Locator.text("Save as HTML", { exact: false })).toExist()
			yield* page.expect(Locator.text("Show bots at work without motion")).toExist()
			for (const name of [
				"Hide panels",
				"Only the name and the tools",
				"Click picks the deepest layer",
				"Zoom using number keys",
				"Nudge settings",
				"Layout guides",
			]) {
				yield* page.expect(Locator.text(name)).toBeAbsent()
			}
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("holds them all on a wide screen", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* menuOn(1280)
			for (const name of ["Hide panels", "Nudge settings", "Layout guides"]) {
				yield* page.expect(Locator.text(name)).toExist()
			}
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("a design's zoom menu on a phone", () => {
	// SEEN in the walk at 390: it named ⌘= and ⇧1 beside each choice, keys a phone has not got
	const hint = (width: number) =>
		Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.expect(HtmlLocator.role("button", { name: "Card" })).toExist()
			yield* page.mounted(Track, { _tag: "Viewed", width, height: 800, all: null })
			yield* page.click(
				Locator.inside(
					HtmlLocator.role("group", { name: "Zoom" }),
					HtmlLocator.role("button", { name: /^\d+%$/u }),
				),
			)
			return page
		})

	it("names no keys", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* hint(390)
			yield* page.expect(HtmlLocator.role("menuitem", { name: "Zoom to fit" })).toExist()
			yield* page
				.expect(
					HtmlLocator.role("menuitem", { name: "Zoom to fit" }).pipe(
						Locator.and(Locator.attr("aria-keyshortcuts", ariaShortcut("shift+1"))),
					),
				)
				.toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("names them on a wide screen", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* hint(1280)
			yield* page
				.expect(HtmlLocator.role("menuitem", { name: "Zoom to fit" }))
				.toHaveAttribute("aria-keyshortcuts", ariaShortcut("shift+1"))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
