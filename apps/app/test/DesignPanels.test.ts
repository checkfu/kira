import { FIRST_PAGE } from "@kira/board/Designs"
import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import type { Play } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { DesignPage } from "../src/design/DesignPage.ts"
import { panelsAsked } from "../src/design/Panels.ts"
import { Track } from "../src/design/Stage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// The panels around a design's canvas, put away for more of the canvas.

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
				},
			],
			person(BEA, 4),
		)
	})

const lists = HtmlLocator.role("complementary", { name: "Pages and layers" })
const tools = HtmlLocator.role("toolbar", { name: "Tools" })
const inspector = HtmlLocator.label("Name")
const comments = HtmlLocator.role("complementary", { name: "Comments" })
const present = HtmlLocator.role("button", { name: "Present" })
const name = HtmlLocator.role("button", { name: "Home screen" })
const back = HtmlLocator.role("button", { name: "Show panels" })

const onPage = (
	work: (
		page: Effect.Success<ReturnType<typeof start>>,
	) => Effect.Effect<void, Play.StepError, TestHost.TestHost>,
) =>
	Effect.gen(function* () {
		const page = yield* start()
		yield* page.click(HtmlLocator.role("button", { name: "Card" }))
		yield* page.expect(inspector).toExist()
		yield* work(page)
	}).pipe(Effect.scoped, Effect.provide(seeded().layer), Effect.runPromise)
const start = () => HtmlPlay.make(File, {})

describe("a design's panels", () => {
	it("go away by their key, and come back by it or by the button over the canvas", () =>
		onPage((page) =>
			Effect.gen(function* () {
				yield* page.expect(back).toBeAbsent()
				yield* page.press(".", { ctrl: true })
				yield* page.expect(lists).toBeAbsent()
				yield* page.expect(tools).toBeAbsent()
				yield* page.expect(inspector).toBeAbsent()
				yield* page.expect(present).toExist()
				yield* page.press(".", { ctrl: true })
				yield* page.expect(lists).toExist()
				yield* page.expect(tools).toExist()
				yield* page.press(".", { ctrl: true })
				yield* page.click(back)
				yield* page.expect(inspector).toExist()
			}),
		))

	it("leave only the file's name and the tools, when that is asked for", () =>
		onPage((page) =>
			Effect.gen(function* () {
				yield* page.press("|", { ctrl: true, shift: true })
				yield* page.expect(present).toBeAbsent()
				yield* page.expect(lists).toBeAbsent()
				yield* page.expect(tools).toExist()
				yield* page.expect(name).toHaveCount(1)
			}),
		))

	it("show again for what is done in them: a layer named, comments read", () =>
		onPage((page) =>
			Effect.gen(function* () {
				yield* page.press(".", { ctrl: true })
				yield* page.click(HtmlLocator.role("button", { name: "Comments" }))
				yield* page.expect(comments).toExist()
				yield* page.expect(lists).toBeAbsent()
				yield* page.mounted(Track, {
					_tag: "PressedStageKey",
					key: "r",
					code: "KeyR",
					mod: true,
					shift: false,
					alt: false,
				})
				yield* page.expect(lists).toExist()
			}),
		))

	it("goes from one way of seeing less to the other, and back to everything", () => {
		assert.strictEqual(panelsAsked("shown", "hidden"), "hidden")
		assert.strictEqual(panelsAsked("hidden", "minimal"), "minimal")
		assert.strictEqual(panelsAsked("minimal", "minimal"), "shown")
	})
})
