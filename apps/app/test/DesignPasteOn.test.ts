import { copiedHtml } from "@kira/board/CopiedWords"
import { FIRST_PAGE } from "@kira/board/Designs"
import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { afterEach, assert, describe, it, vi } from "vitest"
import { DesignPage } from "../src/design/DesignPage.ts"
import { lookOf, lookSwapped } from "../src/design/Drawing.ts"
import { actionOf } from "../src/design/Keys.ts"
import { nudgeTyped } from "../src/design/Nudge.ts"
import { copiedHere } from "../src/design/PasteOn.ts"
import { Track } from "../src/design/StageTrack.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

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
						Toaster(h, { children: [DesignPage(h, { key: "page", props: { id: "f" } })] }),
				}),
		}),
})

const DOT = '<svg viewBox="0 0 10 10" fill="#ff0000"><path d="M0 0h10v10z"/></svg>'

/** A card with a title at an offset and a drawing in its flow. */
const seeded = () => {
	const made = world((board) => {
		board.docs.create({ id: "f", kind: "design", title: "Home screen" }, person(BEA, 2), "k1")
		const add = { _tag: "AddLayer", kind: "frame" } as const
		const inCard = { home: { parent: "card" } }
		board.designs.edit(
			"f",
			0,
			[
				{
					...add,
					id: "o1",
					layer: "card",
					home: { page: FIRST_PAGE },
					place: "i",
					name: "Card",
					styles: { width: "200px", height: "100px", left: "0px", top: "0px" },
				},
				{
					...add,
					...inCard,
					id: "o2",
					layer: "title",
					kind: "text",
					place: "i",
					name: "Title",
					content: "Hello",
					styles: { position: "absolute", left: "20px", top: "10px" },
				},
				{
					...add,
					...inCard,
					id: "o3",
					layer: "dot",
					kind: "vector",
					place: "m",
					name: "Dot",
					content: DOT,
				},
				{ ...add, ...inCard, id: "o4", layer: "box", place: "q", name: "Box" },
			],
			person(BEA, 4),
		)
	})
	const read = () =>
		made.board.designs
			.edit("f", 0, [], person(BEA, 9))
			.layers.filter((each) => !each.deleted && each.parent === "card")
			.toSorted((one, other) => (one.place < other.place ? -1 : 1))
	return { ...made, read }
}

const TITLE = copiedHtml('<div data-layer="title" data-kind="text">Hello</div>', "f")
const press = (key: string, code: string, held: { mod?: boolean; shift?: boolean } = {}) =>
	({ _tag: "PressedStageKey", key, code, mod: false, shift: false, alt: false, ...held }) as const
const row = (name: string) => HtmlLocator.role("button", { name })

/** A clipboard holding this text. */
const holding = (text: string) =>
	vi.stubGlobal("navigator", {
		platform: "MacIntel",
		userAgent: "",
		clipboard: {
			read: () =>
				Promise.resolve([
					{ types: ["text/plain"], getType: () => Promise.resolve(new Blob([text])) },
				]),
		},
	})

const AWAIT_PASTE = Effect.andThen(
	Effect.promise(
		() =>
			new Promise<void>((done) => {
				setTimeout(done, 20)
			}),
	),
	TestHost.settle,
)

afterEach(() => vi.unstubAllGlobals())

describe("pasting in a known place", () => {
	it("reads which layers of this design a copy was of: the outermost, and none of another's", () => {
		const layers = seeded().board.designs.edit("f", 0, [], person(BEA, 9)).layers
		const ids = (html: string) => copiedHere(html, "f", layers).map((each) => each.id)
		const card =
			'<div data-layer="card" data-kind="frame">\n  <div data-layer="title">Hello</div>\n</div>'
		assert.deepStrictEqual(ids(copiedHtml(card, "f")), ["card"])
		assert.deepStrictEqual(ids(`${TITLE}\n<div data-layer="box"></div>`), ["title", "box"])
		assert.deepStrictEqual(ids(copiedHtml(card, "other")), [])
		assert.deepStrictEqual(ids(card), [])
	})

	it("puts a copy right over the layer copied, at its offsets, in one undo", async () => {
		const { layer, read } = seeded()
		holding(TITLE)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(row("Dot"))
			yield* page.mounted(Track, press("v", "KeyV", { mod: true, shift: true }))
			yield* AWAIT_PASTE
			const [first, second] = read()
			assert.deepStrictEqual([first?.id, second?.name, read().length], ["title", "Title", 4])
			assert.deepInclude(second?.styles ?? {}, { left: "20px", top: "10px" })
			yield* page.press("z", { code: "KeyZ", meta: true })
			assert.lengthOf(read(), 3)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("puts a copy where the layer picked is, which goes: placed as that one was", async () => {
		const { layer, read } = seeded()
		holding(TITLE)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(row("Dot"))
			yield* page.mounted(Track, press("r", "KeyR", { mod: true, shift: true }))
			yield* AWAIT_PASTE
			assert.deepStrictEqual(
				read().map((each) => each.name),
				["Title", "Title", "Box"],
			)
			// the drawing stood in the flow, so its stand-in does
			assert.isUndefined(read()[1]?.styles["position"])
			assert.isUndefined(read()[1]?.styles["left"])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says so when what was copied is not of this design, and takes nothing away", async () => {
		const { layer, read } = seeded()
		holding("<p>From elsewhere</p>")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(row("Dot"))
			yield* page.mounted(Track, press("r", "KeyR", { mod: true, shift: true }))
			yield* AWAIT_PASTE
			yield* page
				.expect(Locator.text("Only layers copied in this design can replace the ones you picked."))
				.toExist()
			assert.lengthOf(read(), 3)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("the order keys", () => {
	it("leave a locked layer in place until it is unlocked", async () => {
		const { layer, read } = seeded()
		const order = () => read().map((each) => each.id)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			const lock = press("L", "KeyL", { mod: true, shift: true })
			yield* page.mounted(Track, { _tag: "PressedLayer", layer: "dot", shift: false })
			yield* page.mounted(Track, lock)
			yield* page.expect(row("Unlock Dot")).toExist()
			for (const mod of [false, true]) {
				yield* page.mounted(Track, press("]", "BracketRight", { mod }))
				assert.deepStrictEqual(order(), ["title", "dot", "box"])
				yield* page.mounted(Track, press("[", "BracketLeft", { mod }))
				assert.deepStrictEqual(order(), ["title", "dot", "box"])
			}
			yield* page.mounted(Track, lock)
			yield* page.mounted(Track, press("]", "BracketRight"))
			assert.deepStrictEqual(order(), ["title", "box", "dot"])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("go all the way alone, and one step with the command key", async () => {
		const { layer, read } = seeded()
		const order = () => read().map((each) => each.id)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(row("Dot"))
			const on = (key: string, code: string, mod = false) =>
				Effect.andThen(page.mounted(Track, press(key, code, { mod })), TestHost.settle)
			yield* on("]", "BracketRight")
			assert.deepStrictEqual(order(), ["title", "box", "dot"])
			yield* on("[", "BracketLeft")
			assert.deepStrictEqual(order(), ["dot", "title", "box"])
			yield* on("]", "BracketRight", true)
			assert.deepStrictEqual(order(), ["title", "dot", "box"])
			yield* on("[", "BracketLeft", true)
			assert.deepStrictEqual(order(), ["dot", "title", "box"])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("an arrow with shift", () => {
	it("goes eight pixels, or as far as its settings say", async () => {
		const { board, layer } = seeded()
		const left = () =>
			board.designs.edit("f", 0, [], person(BEA, 9)).layers.find((each) => each.id === "card")
				?.styles["left"]
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(row("Card"))
			const right = press("ArrowRight", "ArrowRight", { shift: true })
			yield* page.mounted(Track, right)
			assert.strictEqual(left(), "8px")
			yield* page.click(HtmlLocator.role("button", { name: "File" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Nudge settings" }))
			yield* page.change(HtmlLocator.label("Arrow with shift"), "20")
			yield* page.click(HtmlLocator.role("button", { name: "Done" }))
			yield* page.expect(HtmlLocator.label("Arrow with shift")).toBeAbsent()
			yield* page.mounted(Track, right)
			assert.strictEqual(left(), "28px")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("is set to whole pixels from one up", () => {
		assert.deepStrictEqual(["12", "12px", " 5 ", "0", "-3", "1.5", "far", ""].map(nudgeTyped), [
			12,
			12,
			5,
			undefined,
			undefined,
			undefined,
			undefined,
			undefined,
		])
	})
})

describe("a drawing's fill and stroke", () => {
	it("change for each other, with svg's own where one was not set", () => {
		const swapped = lookSwapped(DOT)
		assert.deepInclude(lookOf(swapped) ?? {}, { stroke: "#ff0000", fill: "none" })
		assert.deepInclude(lookOf(lookSwapped(swapped)) ?? {}, { stroke: "none", fill: "#ff0000" })
		assert.deepInclude(lookOf(lookSwapped("<svg></svg>")) ?? {}, {
			stroke: "#000000",
			fill: "none",
		})
		assert.strictEqual(lookSwapped("no drawing"), "no drawing")
	})

	it("are swapped by shift and X on the drawing picked", async () => {
		const { layer, read } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(row("Dot"))
			yield* page.mounted(Track, press("X", "KeyX", { shift: true }))
			assert.deepInclude(lookOf(read()[1]?.content ?? "") ?? {}, { stroke: "#ff0000" })
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(
			actionOf({ key: "X", code: "KeyX", mod: true, shift: true, alt: false }),
			"textStyle",
		)
	})
})
