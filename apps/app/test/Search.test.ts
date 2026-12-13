import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { TestClock } from "effect/testing"
import { TestHost } from "effect/ui/testing"
import { describe, it } from "vitest"
import { Search } from "../src/Search.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// The search palette on a real board in memory.

const ThePalette = Html.component({
	name: "ThePalette",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		LocaleProvider(h, {
			props: { locale: "en", labels: KIRA_WORDS },
			view: () => Search(h, { key: "search", props: {} }),
		}),
})

describe("search", () => {
	it("finds a doc and a design file of one title, and says which is the design", async () => {
		const { layer } = world((board) => {
			board.docs.create({ id: "d", title: "Launch plan" }, person(BEA, 2), "k1")
			board.docs.create({ id: "f", kind: "design", title: "Launch plan" }, person(BEA, 3), "k2")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ThePalette, {})
			yield* page.press("k", { meta: true })
			yield* page.type(HtmlLocator.role("searchbox", { name: "Search" }), "launch")
			// one read once the typing pauses
			yield* TestClock.adjust("200 millis")
			yield* TestHost.settle
			yield* page
				.expect(HtmlLocator.role("link", { name: /^Launch plan$/ }))
				.toHaveAttribute("href", "/doc/d")
			// the design file says so, and opens on its own page
			yield* page
				.expect(HtmlLocator.role("link", { name: /^Launch plan\s*Design$/ }))
				.toHaveAttribute("href", "/design/f")
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	it("shows a message's mention by the person's name, not their address", async () => {
		const { layer } = world((board) => {
			const bea = person(BEA, 2)
			board.people.invite("ada@example.com", bea)
			board.people.join("ada@example.com", "Ada", person("ada@example.com", 2))
			board.channels.create({ id: "c1", title: "general" }, bea, "c1")
			board.messages.post(
				{
					id: "m1",
					homeType: "channel",
					home: "c1",
					body: "@ada@example.com the rollout is green",
				},
				bea,
				"m1",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ThePalette, {})
			yield* page.press("k", { meta: true })
			yield* page.type(HtmlLocator.role("searchbox", { name: "Search" }), "rollout")
			yield* TestClock.adjust("200 millis")
			yield* TestHost.settle
			yield* page.expect(HtmlLocator.role("link", { name: /@Ada the rollout is green/ })).toExist()
			yield* page.expect(HtmlLocator.role("link", { name: /ada@example\.com/ })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})
})
