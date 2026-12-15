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
		assert.strictEqual(whiteboardHref("w", "n1"), "/whiteboard/w?shape=n1")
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
