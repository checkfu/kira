import { Effect, Layer, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay, TestHtmlHost } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { describe, it } from "vitest"
import { DRAWN_WORDS, keptDrawn, placeKept } from "../src/Drawn.ts"

// A fault in drawing a page: what was on it stays, with the words in its parts, and it says so.

const ComposerMessage = UiSchema.TaggedEnum({ Wrote: { words: Schema.String } })

/** A part of the page that holds words of its own. */
const Composer = Html.component({
	name: "Composer",
	model: Schema.Struct({ words: Schema.String }),
	message: ComposerMessage,
}).make({
	init: () => ({ words: "" }),
	update: ($, message) =>
		ComposerMessage.match(message, { Wrote: ({ words }) => $.evolve({ words }) }),
	view: (h, { words }) =>
		h.input
			.attrs({ "aria-label": "Words", value: words })
			.on("input", ({ value }) => ComposerMessage.Wrote({ words: value })),
})

/** Whether drawing the page fails: the world's, not the page's, so it can pass by itself. */
let faulty = false

const PageMessage = UiSchema.TaggedEnum({ Counted: {} })

const Page = Html.component({
	name: "Page",
	model: Schema.Struct({ count: Schema.Int }),
	message: PageMessage,
}).make({
	init: () => ({ count: 0 }),
	update: ($, message) =>
		PageMessage.match(message, { Counted: () => $.evolve({ count: (count) => count + 1 }) }),
	view: keptDrawn((h, { count }) => {
		if (faulty) {
			throw new Error("a fault")
		}
		return h.div.children(
			Composer(h, { key: "composer" }),
			h.button.on("click", PageMessage.Counted()).children(`Count ${count}`),
		)
	}),
})

/** Draws what it is given, in its own turn: a menu's area, a list's rows. */
const Around = Html.component({
	name: "Around",
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({ init: () => ({}), update: ($) => $.model, parts: () => ({}) })

const Parted = Html.component({
	name: "Parted",
	model: Schema.Struct({ count: Schema.Int }),
	message: PageMessage,
}).make({
	init: () => ({ count: 0 }),
	update: ($, message) =>
		PageMessage.match(message, { Counted: () => $.evolve({ count: (count) => count + 1 }) }),
	view: keptDrawn((h, { count }) =>
		h.div.children(
			h.button.on("click", PageMessage.Counted()).children(`Count ${count}`),
			Around(h, {
				view: () =>
					placeKept(h, () => {
						if (faulty) {
							throw new Error("a fault")
						}
						return h.p.children(`Inside ${count}`)
					}),
			}),
		),
	),
})

const layers = TestHtmlHost.layer().pipe(Layer.provideMerge(TestHost.layer()))
const again = HtmlLocator.role("button", { name: "Try again" })

describe("a page that could not be drawn", () => {
	it("keeps what was on it, with the words in its parts, and draws its kept state again", async () => {
		faulty = false
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			const words = HtmlLocator.role("textbox", { name: "Words" })
			yield* page.type(words, "not yet saved")
			faulty = true
			yield* page.click(HtmlLocator.role("button", { name: "Count 0" }))
			yield* page.expect(Locator.text(DRAWN_WORDS.line)).toExist()
			yield* page.expect(words).toHaveValue("not yet saved")
			// still at fault: it stays as it is
			yield* page.click(again)
			yield* page.expect(Locator.text(DRAWN_WORDS.line)).toExist()
			yield* page.expect(words).toHaveValue("not yet saved")
			faulty = false
			yield* page.click(again)
			yield* page.expect(Locator.text(DRAWN_WORDS.line)).toBeAbsent()
			yield* page.expect(words).toHaveValue("not yet saved")
			// the press that met the fault was counted
			yield* page.expect(HtmlLocator.role("button", { name: "Count 1" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layers), Effect.runPromise)
	})

	it("says so in the page's place when nothing was drawn yet, and draws it on a later try", async () => {
		faulty = true
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(Locator.text(DRAWN_WORDS.page)).toExist()
			faulty = false
			yield* page.click(again)
			yield* page.expect(Locator.text(DRAWN_WORDS.page)).toBeAbsent()
			yield* page.expect(HtmlLocator.role("button", { name: "Count 0" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layers), Effect.runPromise)
	})

	it("says so in the place of a part another component draws, and draws that again", async () => {
		faulty = false
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Parted, {})
			yield* page.expect(Locator.text("Inside 0")).toExist()
			faulty = true
			yield* page.click(HtmlLocator.role("button", { name: "Count 0" }))
			yield* page.expect(Locator.text(DRAWN_WORDS.part)).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Count 1" })).toExist()
			faulty = false
			yield* page.click(again)
			yield* page.expect(Locator.text(DRAWN_WORDS.part)).toBeAbsent()
			yield* page.expect(Locator.text("Inside 1")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layers), Effect.runPromise)
	})
})
