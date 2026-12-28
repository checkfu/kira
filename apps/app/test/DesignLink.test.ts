import { FIRST_PAGE } from "@kira/board/Designs"
import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Router } from "effect/ui"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { afterEach, assert, beforeEach, describe, it, vi } from "vitest"
import { DesignPage } from "../src/design/DesignPage.ts"
import { designHref } from "../src/routes.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// KIR-423: a design's Share menu copies a link to the file, to the page shown, or to the layer
// picked (⌘L), for members only (it is kira's own address, which asks for a sign-in); and a link
// to a page or layer opens there, with the layer picked.

const SITE = "https://kira.test"

const Opened = Html.component({
	name: "Opened",
	props: Schema.Struct({ layer: Schema.NullOr(Schema.String) }),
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
								DesignPage(h, {
									key: "page",
									props: {
										id: "f",
										page: h.props.layer === null ? null : FIRST_PAGE,
										layer: h.props.layer,
									},
								}),
							],
						}),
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
					styles: { display: "flex", "background-color": "#ffffff" },
				},
			],
			person(BEA, 4),
		)
	})

describe("a link to a design, a page or a layer", () => {
	it("opens the comments beside the canvas for a link to a message", async () => {
		const { layer } = world((board) => {
			board.docs.create({ id: "f", kind: "design", title: "Launch" }, person(BEA, 1), "file")
			board.messages.post(
				{ id: "first", homeType: "doc", home: "f", body: "Is it ready?" },
				person(BEA, 2),
				"post",
			)
		})
		await Effect.gen(function* () {
			const router = yield* Router.Router
			yield* router.navigate("/design/f#message-first")
			const page = yield* HtmlPlay.make(Opened, { layer: null })
			yield* page.expect(Locator.text("Is it ready?")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: /^Comments/u }))
			yield* page.expect(Locator.text("Is it ready?")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("switches between a pin and a resolved link with the comments closed or open", async () => {
		const { board, layer } = seeded()
		const by = person(BEA, 9)
		const home = { homeType: "doc" as const, home: "f" }
		board.messages.post({ ...home, id: "old", body: "Already addressed" }, by, "post")
		board.messages.edit("old", "resolved", false, true, by, "resolve")
		board.messages.post(
			{
				...home,
				id: "pin",
				body: "Add a footer",
				spot: { quote: "Page 1", at: 0, place: { page: FIRST_PAGE, x: 40, y: 24 } },
			},
			by,
			"pinned",
		)
		await Effect.gen(function* () {
			const router = yield* Router.Router
			const link = "/design/f#message-old"
			yield* router.navigate(link)
			const page = yield* HtmlPlay.make(Opened, { layer: null })
			const old = Locator.text("Already addressed")
			yield* page.expect(old).toExist()
			const pin = HtmlLocator.role("button", { name: /^Open comment at a point on/u })
			const open = Locator.text("Add a footer")
			for (const closeFirst of [true, false]) {
				if (closeFirst) {
					yield* page.click(HtmlLocator.role("button", { name: /^Comments/u }))
					yield* page.expect(old).toBeAbsent()
				}
				yield* page.click(pin)
				yield* page.expect(open).toExist()
				yield* router.navigate(link)
				yield* TestHost.settle
				yield* page.expect(old).toExist()
			}
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	const copied: Array<string> = []
	beforeEach(() => {
		copied.length = 0
		vi.stubGlobal("location", new URL(`${SITE}/`))
		vi.stubGlobal("navigator", {
			platform: "MacIntel",
			userAgent: "",
			clipboard: { writeText: (text: string) => Promise.resolve(void copied.push(text)) },
		})
	})
	afterEach(() => {
		vi.unstubAllGlobals()
	})

	it("names the page and the layer in the address", () => {
		assert.strictEqual(designHref("f"), "/design/f")
		assert.strictEqual(designHref("f", { page: "p1" }), "/design/f?page=p1")
		assert.strictEqual(
			designHref("f", { page: "p1", layer: "card" }),
			"/design/f?page=p1&layer=card",
		)
	})

	it("opens on the layer it names, picked", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Opened, { layer: "card" })
			yield* page.expect(HtmlLocator.label("Name")).toHaveValue("Card")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("is copied from Share: to the file, the page and the layer picked", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Opened, { layer: null })
			yield* page.click(HtmlLocator.role("button", { name: "Share" }))
			// no layer is picked: that one is off
			yield* page
				.expect(HtmlLocator.role("menuitem", { name: /Copy link to layer/u }))
				.toHaveAttribute("aria-disabled", "true")
			yield* page.click(HtmlLocator.role("menuitem", { name: /Copy link to file/u }))
			yield* page.expect(Locator.text("Copied the link to this design")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Share" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: /Copy link to page/u }))
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.click(HtmlLocator.role("button", { name: "Share" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: /Copy link to layer/u }))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(copied, [
			`${SITE}/design/f`,
			`${SITE}/design/f?page=${FIRST_PAGE}`,
			`${SITE}/design/f?page=${FIRST_PAGE}&layer=card`,
		])
	})

	it("is copied by ⌘L: the layer picked, or the page with none", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Opened, { layer: null })
			const canvas = HtmlLocator.role("application", { name: "Canvas" })
			yield* page.keydown(canvas, "l", { code: "KeyL", meta: true })
			yield* page.click(HtmlLocator.role("button", { name: "Card" }))
			yield* page.keydown(canvas, "l", { code: "KeyL", meta: true })
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(copied, [
			`${SITE}/design/f?page=${FIRST_PAGE}`,
			`${SITE}/design/f?page=${FIRST_PAGE}&layer=card`,
		])
	})
})
