import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Router } from "effect/ui"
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

// KIR-384: a link to a whiteboard, and to the shapes picked or a frame: for members only, as the
// address is the app's own. The board a link opens has those shapes picked.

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
						{ id: "n2", kind: "text", name: "Text", x: 40, y: 140, w: 120, h: 24, text: "Test it" },
					],
				},
			],
			person(BEA, 3),
			"k2",
		)
	}).layer

const picked = (count: string) => Locator.attr("data-selected", count)

const copying = () => {
	const copied: Array<string> = []
	vi.stubGlobal("location", { origin: "https://kira.test", pathname: "/", search: "" })
	vi.stubGlobal("navigator", {
		platform: "MacIntel",
		userAgent: "",
		clipboard: {
			writeText: (text: string) => {
				copied.push(text)
				return Promise.resolve()
			},
		},
	})
	return copied
}

afterEach(() => {
	vi.unstubAllGlobals()
})

describe("a link to a whiteboard and to the shapes picked", () => {
	it("opens the comments beside the canvas for a link to a message", async () => {
		const { layer } = world((board) => {
			board.docs.create({ id: "w", kind: "whiteboard", title: "Launch" }, person(BEA, 1), "file")
			board.messages.post(
				{ id: "first", homeType: "doc", home: "w", body: "Is it ready?" },
				person(BEA, 2),
				"post",
			)
		})
		await Effect.gen(function* () {
			const router = yield* Router.Router
			yield* router.navigate("/whiteboard/w#message-first")
			const page = yield* HtmlPlay.make(Opened, { shape: null })
			yield* page.expect(Locator.text("Is it ready?")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: /^Comments/u }))
			yield* page.expect(Locator.text("Is it ready?")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("names every shape in the address, and none for the board itself", () => {
		const shapes = (href: string) => new URL(href, "https://kira.test").searchParams.get("shape")
		assert.strictEqual(shapes(whiteboardHref("w", ["n1", "n2"])), "n1,n2")
		assert.strictEqual(shapes(whiteboardHref("w", ["n1"])), "n1")
		assert.strictEqual(whiteboardHref("w"), "/whiteboard/w")
		assert.strictEqual(whiteboardHref("w", []), "/whiteboard/w")
	})

	it("opens with each shape it names picked", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Opened, { shape: "n1,n2" })
			yield* page.expect(picked("2")).toExist()
		}).pipe(Effect.scoped, Effect.provide(seeded()), Effect.runPromise)
	})

	it("is copied by ⌘L: the shapes picked, and the board's own with none", async () => {
		const copied = copying()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Opened, { shape: null })
			yield* page.press("l", { code: "KeyL", meta: true })
			yield* page.expect(Locator.text("Copied the link to this whiteboard")).toExist()
			const two = yield* HtmlPlay.make(Opened, { shape: "n1,n2" })
			yield* two.expect(picked("2")).toExist()
			yield* two.press("l", { code: "KeyL", meta: true })
			yield* two.expect(Locator.text("Copied the link to the selection")).toExist()
		}).pipe(Effect.scoped, Effect.provide(seeded()), Effect.runPromise)
		assert.deepStrictEqual(copied, [
			"https://kira.test/whiteboard/w",
			"https://kira.test/whiteboard/w?shape=n1%2Cn2",
		])
	})

	it("is copied from Share: to the board, and to the selection once something is picked", async () => {
		const copied = copying()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Opened, { shape: null })
			yield* page.click(HtmlLocator.role("button", { name: "Share" }))
			yield* page
				.expect(HtmlLocator.role("menuitem", { name: /Copy link to selection/u }))
				.toHaveAttribute("aria-disabled", "true")
			yield* page.click(HtmlLocator.role("menuitem", { name: /Copy link to board/u }))
			yield* page.expect(Locator.text("Copied the link to this whiteboard")).toExist()
			const two = yield* HtmlPlay.make(Opened, { shape: "n1,n2" })
			yield* two.click(HtmlLocator.role("button", { name: "Share" }))
			yield* two.click(HtmlLocator.role("menuitem", { name: /Copy link to selection/u }))
		}).pipe(Effect.scoped, Effect.provide(seeded()), Effect.runPromise)
		assert.deepStrictEqual(copied, [
			"https://kira.test/whiteboard/w",
			"https://kira.test/whiteboard/w?shape=n1%2Cn2",
		])
	})
})
