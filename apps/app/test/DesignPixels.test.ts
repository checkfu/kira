import { FIRST_PAGE } from "@kira/board/Designs"
import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { DesignPage } from "../src/design/DesignPage.ts"
import { actionOf } from "../src/design/Keys.ts"
import { halved, kept } from "../src/design/Pixels.ts"
import { resized } from "../src/design/Resize.ts"
import { Track } from "../src/design/Stage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"
import { layerOf } from "./layers.ts"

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

const MOD = { mod: true, shift: false, alt: false }
const QUOTE = { key: "'", code: "Quote" }

describe("a carried frame", () => {
	it("shows the lines it meets, and keeps its own layout guides as they are", async () => {
		const { board, layer } = seeded()
		const line = Locator.attr("x1")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.mounted(Track, { _tag: "Viewed", width: 1000, height: 800, all: null })
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.mounted(Track, {
				_tag: "Guided",
				lines: [{ x1: 40, y1: 0, x2: 40, y2: 90 }],
			})
			yield* TestHost.settle
			yield* page.expect(line).toHaveAttribute("x1", "40")
			yield* page.mounted(Track, { _tag: "Guided", lines: [] })
			yield* page.expect(line).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const card = board.designs
			.edit("f", 0, [], person(BEA, 9))
			.layers.find((each) => each.id === "card")
		assert.isNull(card?.guides ?? null)
	})
})

describe("whole pixels", () => {
	it("are what a carried layer lands on, until this person turns that off", async () => {
		const { board, layer } = seeded()
		const left = () =>
			board.designs.edit("f", 0, [], person(BEA, 9)).layers.find((each) => each.id === "card")
				?.styles["left"]
		// looked at from 300%: 10 of the stage's pixels are three and a third of the page's
		const carry = {
			_tag: "MovedLayer",
			layer: "card",
			phase: "end",
			dx: 10,
			dy: 0,
			from: { x: 0, y: 0 },
		} as const
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.mounted(Track, { _tag: "Viewed", width: 1000, height: 800, all: null })
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			for (const _ of Array.from({ length: 12 })) {
				yield* page.mounted(Track, { _tag: "PressedStageKey", key: "=", code: "Equal", ...MOD })
			}
			yield* page.mounted(Track, carry)
			yield* TestHost.settle
			assert.match(left() ?? "", /^\d+px$/u)
			yield* page.mounted(Track, {
				_tag: "PressedStageKey",
				...QUOTE,
				...MOD,
				shift: true,
			})
			yield* page.mounted(Track, { ...carry, from: { x: 0.25, y: 0 } })
			yield* TestHost.settle
			assert.match(left() ?? "", /^\d+\.\d+px$/u)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("are drawn from 600%, until this person hides them", async () => {
		const { layer } = seeded()
		const grid = Locator.attr("data-pixel-grid")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.mounted(Track, { _tag: "Viewed", width: 1000, height: 800, all: null })
			yield* page.expect(grid).toBeAbsent()
			for (const _ of Array.from({ length: 20 })) {
				yield* page.mounted(Track, { _tag: "PressedStageKey", key: "=", code: "Equal", ...MOD })
			}
			yield* page.expect(grid).toExist()
			yield* page.mounted(Track, { _tag: "PressedStageKey", ...QUOTE, ...MOD })
			yield* page.expect(grid).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("are turned on and off by their keys", () => {
		assert.strictEqual(actionOf({ ...QUOTE, ...MOD }), "togglePixelGrid")
		assert.strictEqual(actionOf({ ...QUOTE, ...MOD, shift: true }), "togglePixelSnap")
	})

	it("are what a size is kept in, or hundredths of them", () => {
		assert.strictEqual(kept(3.336, true), 3)
		assert.strictEqual(kept(3.336, false), 3.34)
		const card = layerOf("card", { styles: { width: "100px" } })
		const began = {
			layer: "card",
			width: 100,
			height: 50,
			turn: 0,
			lies: 0,
			place: null,
			middle: { x: 50, y: 25 },
		}
		const width = (fine: boolean) =>
			resized([card], [began], {
				edge: "right",
				dx: 3.336,
				dy: 0,
				keep: false,
				centre: false,
				fine,
			})[0]?.styles["width"]
		assert.deepStrictEqual([width(false), width(true)], ["103px", "103.34px"])
	})

	it("take a path's points halfway too, counted on the canvas however large the path is drawn", () => {
		assert.deepStrictEqual(halved({ x: 1.3, y: 1.1, hx: 0.2 }, true), { x: 1.5, y: 1, hx: 0.2 })
		assert.deepStrictEqual(halved({ x: 1.3, y: 1.1 }, false), { x: 1.3, y: 1.1 })
		// drawn twice its size, half a pixel is a quarter of one of its own units
		const from = { x: 0, y: 0, across: 2, down: 2 }
		assert.deepStrictEqual(halved({ x: 1.3, y: 1.1 }, true, from), { x: 1.25, y: 1 })
	})
})
