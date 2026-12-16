import { FIRST_PAGE } from "@kira/board/Designs"
import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { DesignPage } from "../src/design/DesignPage.ts"
import {
	besideAll,
	FRAME_PRESETS,
	plainFrame,
	presetNamed,
	presetOf,
	presetsFound,
} from "../src/design/FramePresets.ts"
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

/** A design with one frame on its page, a card placed at the page's corner. */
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
					styles: { width: "200px", height: "100px", left: "0px", top: "0px" },
				},
			],
			person(BEA, 4),
		)
	})

type Board = ReturnType<typeof world>["board"]

/** The frames on the page beside the card. */
const made = (board: Board) =>
	board.designs
		.edit("f", 0, [], person(BEA, 9))
		.layers.filter((each) => !each.deleted && each.parent === null && each.id !== "card")

const sizeOf = (layer: { readonly styles: Readonly<Record<string, string>> } | undefined) => [
	layer?.styles["width"],
	layer?.styles["height"],
	layer?.styles["min-height"],
	layer?.styles["display"],
]

const tool = HtmlLocator.role("button", { name: "Add frame" })
const sizes = HtmlLocator.role("complementary", { name: "Frame sizes" })

/** Where everything drawn is, as the stage says it. */
const viewed = {
	_tag: "Viewed",
	width: 1000,
	height: 800,
	all: { x: 100, y: 80, width: 200, height: 100 },
} as const

const names = (typed: string) =>
	presetsFound(typed).flatMap(({ presets }) => presets.map((each) => each.name))

describe("the search of the frame sizes", () => {
	it("finds one by its name, by what it is for, or by a number in its size", () => {
		assert.deepStrictEqual(names("a4"), ["A4"])
		assert.deepStrictEqual(names("watch"), ["Watch, small", "Watch, large"])
		assert.deepStrictEqual(names("1280"), ["Tablet, wide", "Laptop", "Video thumbnail"])
		for (const typed of ["1280x720", "1280 × 720", "1280*72", " 1280X720 "]) {
			assert.deepStrictEqual(names(typed), ["Video thumbnail"])
		}
		assert.deepStrictEqual(names("1280x"), ["Tablet, wide", "Laptop", "Video thumbnail"])
		assert.deepStrictEqual(names("16:9"), ["Slide 16:9"])
		assert.deepStrictEqual(names("billboard"), [])
		assert.lengthOf(names(""), FRAME_PRESETS.flatMap(({ presets }) => [...presets]).length)
	})

	it("is at the top of the list, and what it finds is picked as any is", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.mounted(Track, viewed)
			yield* page.click(tool)
			yield* page.type(HtmlLocator.label("Search frame sizes"), "1280x720")
			const rows = Locator.inside(sizes, HtmlLocator.role("button"))
			yield* page.expect(rows).toHaveCount(1)
			yield* page.click(rows)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(sizeOf(made(board)[0]).slice(0, 2), ["1280px", "720px"])
	})
})

describe("the frame tool", () => {
	it("draws a plain frame as large as it is dragged, and a click makes the size last picked", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.mounted(Track, viewed)
			yield* page.expect(sizes).toBeAbsent()
			yield* page.click(tool)
			yield* page.expect(sizes).toExist()
			yield* page.mounted(Track, {
				_tag: "Drew",
				box: { x: 500, y: 300, width: 200, height: 150 },
				over: null,
			})
			yield* TestHost.settle
			yield* page.expect(sizes).toBeAbsent()
			assert.deepStrictEqual(sizeOf(made(board)[0]), ["200px", "150px", undefined, undefined])
			// the list makes one, and is what a click makes from then on
			yield* page.click(tool)
			yield* page.click(Locator.inside(sizes, Locator.text("A5")))
			yield* page.expect(sizes).toBeAbsent()
			assert.deepStrictEqual(sizeOf(made(board)[1]), ["420px", "595px", undefined, undefined])
			yield* page.click(tool)
			yield* page.mounted(Track, {
				_tag: "Drew",
				box: { x: 500, y: 700, width: 0, height: 0 },
				over: null,
			})
			yield* TestHost.settle
			assert.deepStrictEqual(sizeOf(made(board)[2]), ["420px", "595px", undefined, undefined])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("keeps a frame drawn in another at the size it was drawn, however little room there is", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.mounted(Track, viewed)
			yield* page.click(tool)
			yield* page.mounted(Track, {
				_tag: "Drew",
				box: { x: 120, y: 90, width: 60, height: 30 },
				over: "card",
			})
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const drawn = board.designs
			.edit("f", 0, [], person(BEA, 9))
			.layers.find((each) => each.parent === "card" && each.styles["height"] === "30px")
		assert.strictEqual(drawn?.styles["flex-shrink"], "0")
	})

	it("keeps a fixed height fixed when the frame is sized as another screen", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(tool)
			yield* page.click(Locator.inside(sizes, Locator.text("A5")))
			yield* page.change(HtmlLocator.label("Screen"), "A4")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(sizeOf(made(board)[0]), ["595px", "842px", undefined, undefined])
	})

	it("names the frame made around a loose shape Frame, and the shape stays picked", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Add rectangle" }))
			yield* page.mounted(Track, {
				_tag: "Drew",
				box: { x: 500, y: 300, width: 80, height: 50 },
				over: null,
			})
			yield* TestHost.settle
			const [around] = made(board)
			assert.strictEqual(around?.name, "Frame")
			const shape = board.designs
				.edit("f", 0, [], person(BEA, 9))
				.layers.find((each) => each.parent === around?.id)
			yield* page
				.expect(HtmlLocator.role("application", { name: "Canvas" }))
				.toHaveAttribute("data-selected", shape?.id ?? "")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("the sizes of frames", () => {
	it("are each named once, and a name no longer there is the first", () => {
		const names = FRAME_PRESETS.flatMap(({ presets }) => presets.map((each) => each.name))
		assert.strictEqual(new Set(names).size, names.length)
		assert.strictEqual(presetNamed("Gone").name, "Phone")
		assert.strictEqual(presetNamed(undefined).name, "Phone")
	})

	it("are known again on a frame, by its fixed height or its least one", () => {
		assert.strictEqual(presetOf(plainFrame(presetNamed("A4")))?.name, "A4")
		assert.strictEqual(presetOf({ width: "390px", "min-height": "844px" })?.name, "Phone")
		assert.isUndefined(presetOf({ width: "390px", "min-height": "844px", height: "900px" }))
	})

	it("go to the right of everything drawn, level with its top, whatever the zoom", () => {
		assert.deepStrictEqual(besideAll({ x: 100, y: 50, width: 200 }, { x: 1000, y: 0, zoom: 2 }), {
			x: 1230,
			y: 25,
		})
		assert.isNull(besideAll(null, { x: 0, y: 0, zoom: 1 }))
	})
})
