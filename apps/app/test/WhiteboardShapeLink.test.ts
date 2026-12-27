import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { afterEach, assert, describe, it, vi } from "vitest"
import { NowProvider } from "../src/Now.ts"
import { whiteboardHref } from "../src/routes.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { reduce } from "../src/ui/uicontext/components/canvas/Viewport.core.ts"
import type { CanvasViewportProps } from "../src/ui/uicontext/components/canvas/Viewport.core.ts"
import { shownShapes } from "../src/whiteboard/ShownShapes.ts"
import { WhiteboardSaver } from "../src/whiteboard/Saver.ts"
import { WhiteboardPage } from "../src/whiteboard/WhiteboardPage.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A link to one shape of a whiteboard: copied from the shape's menu, and the board it opens has
// that shape picked and in view.

const Opened = Html.component({
	name: "Opened",
	props: Schema.Struct({ shape: Schema.NullOr(Schema.String) }),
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
								WhiteboardSaver(h, {
									key: "saver",
									open: "w",
									children: WhiteboardPage(h, {
										key: "page",
										props: { id: "w", shape: h.props.shape },
									}),
								}),
							],
						}),
				}),
		}),
})

const seeded = () =>
	world((board) => {
		board.docs.create({ id: "w", kind: "whiteboard", title: "Launch sketch" }, person(BEA, 2), "k1")
		board.whiteboards.change(
			"w",
			[
				{
					_tag: "Create",
					shapes: [
						{ id: "n1", kind: "text", name: "Text", x: 40, y: 40, w: 120, h: 24, text: "Ship it" },
					],
				},
			],
			person(BEA, 3),
			"k2",
		)
	}).layer

const picked = (count: string) => Locator.attr("data-selected", count)

afterEach(() => {
	vi.unstubAllGlobals()
})

describe("a link to a shape", () => {
	it("is the board's address with the shape in it, and the board's own without", () => {
		assert.strictEqual(whiteboardHref("w", ["n1"]), "/whiteboard/w?shape=n1")
		assert.strictEqual(whiteboardHref("w"), "/whiteboard/w")
	})

	it("opens the board with that shape picked, and with nothing picked when it is gone", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Opened, { shape: "n1" })
			yield* page.expect(picked("1")).toExist()
			const gone = yield* HtmlPlay.make(Opened, { shape: "n9" })
			yield* gone.expect(Locator.text("Ship it")).toExist()
			yield* gone.expect(picked("0")).toExist()
		}).pipe(Effect.scoped, Effect.provide(seeded()), Effect.runPromise)
	})

	it("is copied from the shape's menu, and a toast says so", async () => {
		const copied: Array<string> = []
		vi.stubGlobal("location", { origin: "https://kira.test", pathname: "/", search: "" })
		vi.stubGlobal("navigator", {
			clipboard: {
				writeText: (text: string) => {
					copied.push(text)
					return Promise.resolve()
				},
			},
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Opened, { shape: "n1" })
			yield* page.expect(picked("1")).toExist()
			yield* page.fire(Locator.attr("data-board-canvas", ""), "contextmenu", {
				clientX: 40,
				clientY: 40,
				button: 2,
			})
			yield* page.click(HtmlLocator.role("menuitem", { name: /^Copy link to shape/ }))
			yield* page.expect(Locator.text("Copied the link to the shape")).toExist()
		}).pipe(Effect.scoped, Effect.provide(seeded()), Effect.runPromise)
		assert.deepStrictEqual(copied, ["https://kira.test/whiteboard/w?shape=n1"])
	})
})

// SEEN: a link to a box 100 px wide opened its board at 586%, with nothing else of the board in view
describe("the view a link to a shape opens", () => {
	const opened = (
		w: number,
		more: Partial<CanvasViewportProps>,
		reveal = "a",
		size = { w: 1000, h: 800 },
	) =>
		reduce(
			{
				label: "Board",
				shapes: [
					{ id: "a", kind: "rect", name: "Step", x: 900, y: 700, w, h: w },
					{ id: "b", kind: "rect", name: "Step", x: 100, y: 100, w, h: w },
				],
				selection: [],
				tool: "select",
				idPrefix: "t",
				...more,
			},
			{
				camera: { x: 0, y: 0, zoom: 1 },
				size,
				gesture: { _tag: "Idle" },
				hover: null,
				pointer: null,
				space: false,
				alt: false,
				scope: null,
				editing: null,
				draft: "",
				holdDraft: false,
				revealed: null,
				pendingReveal: null,
				trail: [],
				nonce: "t",
				counter: 0,
			},
			{ _tag: "ChangedReveal", reveal },
		).model.camera

	for (const width of [525, 1200]) {
		it(`keeps the first handle below the menu on a phone with a ${width}px board`, () => {
			const camera = opened(
				200,
				{
					sketch: true,
					insets: { top: 64 },
					shapes: [
						{ id: "a", kind: "rect", name: "Start", x: 0, y: 0, w: 200, h: 200 },
						{ id: "b", kind: "rect", name: "End", x: width - 200, y: 0, w: 200, h: 200 },
					],
				},
				"all",
				{ w: 375, h: 658 },
			)
			assert.isAbove(-camera.y * camera.zoom, 64)
			assert.isAtLeast(camera.zoom, 0.5)
		})
	}

	it("has the shape in its middle, no larger than it is", () => {
		assert.deepStrictEqual(opened(100, { sketch: true }), { zoom: 1, x: 450, y: 350 })
	})

	it("takes in every shape a link names, not only the first", () => {
		const camera = opened(100, { sketch: true }, "a,b:1")
		// the screen is 1000 by 800: both boxes, 100 to 1000 across, are inside it
		for (const [x, y] of [
			[100, 100],
			[1000, 800],
		] as const) {
			const at = { x: (x - camera.x) * camera.zoom, y: (y - camera.y) * camera.zoom }
			assert.isAtLeast(at.x, 0)
			assert.isAtMost(at.x, 1000)
			assert.isAtLeast(at.y, 0)
			assert.isAtMost(at.y, 800)
		}
	})

	it("asks the viewport for all the shapes named, with the count that asks again", () => {
		assert.strictEqual(shownShapes("n1,n2:3").reveal, "n1,n2:3")
		assert.strictEqual(shownShapes("n1:0").reveal, "n1:0")
		assert.strictEqual(shownShapes(null).reveal, null)
		assert.strictEqual(shownShapes(":2").reveal, null)
	})

	it("takes in a shape larger than the screen", () => {
		assert.isBelow(opened(2000, { sketch: true }).zoom, 0.5)
	})

	it("goes close to a design's layer, as before", () => {
		assert.isAbove(opened(100, {}).zoom, 5)
	})
})
