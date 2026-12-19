import { Refused } from "@kira/board/Refused"
import { Effect, Layer, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { AutomationPage } from "../src/AutomationPage.ts"
import { AutomationOf } from "../src/Kira.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { StageMessage, world } from "./world.ts"

// KIR-1049: an automation's page said "It may have been erased" for any read that failed: one that
// is not there is the page every missing address has, and one that could not be read says so.

const TheAutomation = Html.component({
	name: "TheAutomation",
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
					view: () => AutomationPage(h, { key: "page", props: { id: "a_missing" } }),
				}),
		}),
})

const down = () => Effect.fail(new Refused({ tag: "Unavailable", message: "Not now." }))

describe("an automation's page that cannot show one", () => {
	it("is the page every missing address has, with a way back to Automations", async () => {
		const { layer } = world()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			yield* page.expect(Locator.text("There's no such automation")).toExist()
			yield* page.expect(HtmlLocator.role("link", { name: "Go to Automations" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says it couldn't load it when the read failed, and never that it was erased", async () => {
		const { layer } = world()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			yield* page.expect(Locator.text("Couldn't load this automation")).toExist()
			yield* page.expect(Locator.text("erased", { exact: false })).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(layer, AutomationOf.toLayer(Effect.succeed(down)))),
			Effect.runPromise,
		)
	})
})
