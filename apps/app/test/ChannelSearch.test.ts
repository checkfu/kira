import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { ChannelSearch, hitWords } from "../src/ChannelSearch.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// Search inside one conversation: what was said there, found, a hit opening the channel at it.

const Stage = Html.component({
	name: "SearchStage",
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
						ChannelSearch(h, { key: "search", props: { channel: "c1", title: "general" } }),
				}),
		}),
})

describe("search in a channel", () => {
	it("finds what was said there and not in another channel, and says when nothing was", async () => {
		const { layer } = world((made) => {
			const bea = person(BEA, 2)
			made.channels.create({ id: "c1", title: "general" }, bea, "c1")
			made.channels.create({ id: "c2", title: "random" }, bea, "c2")
			made.messages.post(
				{ id: "m1", homeType: "channel", home: "c1", body: "Lunch at noon?" },
				bea,
				"m1",
			)
			made.messages.post(
				{ id: "m2", homeType: "channel", home: "c2", body: "Lunch is on me" },
				bea,
				"m2",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.click(HtmlLocator.role("button", { name: "Search this conversation" }))
			yield* page.type(HtmlLocator.label("Search general"), "lunch")
			yield* TestHost.settle
			const hits = HtmlLocator.role("list", { name: "Found messages" })
			yield* page.expect(Locator.inside(hits, Locator.text("Lunch at noon?"))).toExist()
			yield* page.expect(Locator.text("Lunch is on me")).toBeAbsent()
			yield* page
				.expect(Locator.inside(hits, HtmlLocator.role("link")))
				.toHaveAttribute("href", "/chat/c1?thread=m1#message-m1")
			yield* page.type(HtmlLocator.label("Search general"), "zebra")
			yield* TestHost.settle
			yield* page.expect(Locator.text("Nothing said here has those words.")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("opening the search", () => {
	it("puts the caret in its field as it opens, so what is typed next lands there", async () => {
		const { layer } = world((made) => {
			made.channels.create({ id: "c1", title: "general" }, person(BEA, 2), "c1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.click(HtmlLocator.role("button", { name: "Search this conversation" }))
			yield* TestHost.settle
			yield* page.expect(HtmlLocator.label("Search general")).toBeFocused()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("a found message's words", () => {
	it("are one line, cut where they run long", () => {
		assert.strictEqual(hitWords("  Two\n\nlines   here "), "Two lines here")
		assert.strictEqual(hitWords("x".repeat(200)), `${"x".repeat(160)}…`)
	})
})
