import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { Yours } from "../src/bots/Yours.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { StageMessage, world } from "./world.ts"

const TheYours = Html.component({
	name: "TheYours",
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
					view: () => ToastProvider(h, { props: {}, view: () => Yours(h, { key: "page" }) }),
				}),
		}),
})

describe("making a bot of your own", () => {
	it("names what it looks like as a group, one mark picked at a time", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheYours, {})
			const marks = HtmlLocator.role("radiogroup", { name: "Looks like" })
			yield* page.expect(Locator.inside(marks, HtmlLocator.role("radio"))).toHaveCount(8)
			yield* page
				.expect(HtmlLocator.role("radio", { name: "🦊" }))
				.toHaveAttribute("aria-checked", "true")
			yield* page.click(HtmlLocator.role("radio", { name: "🦉" }))
			yield* page
				.expect(HtmlLocator.role("radio", { name: "🦉" }))
				.toHaveAttribute("aria-checked", "true")
			yield* page
				.expect(HtmlLocator.role("radio", { name: "🦊" }))
				.toHaveAttribute("aria-checked", "false")
		}).pipe(Effect.scoped, Effect.provide(world().layer), Effect.runPromise)
	})

	it("says under the instructions what they are for, read out with the field", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheYours, {})
			const field = HtmlLocator.role("textbox", { name: "What it should do" })
			// a sentence goes under the field, not squeezed onto the label's line as a hint
			yield* page.expect(field).toHaveAttribute("aria-describedby", "bot-instructions-description")
			yield* page
				.expect(Locator.attr("id", "bot-instructions-description"))
				.toHaveText(/It acts in Kira as you/u)
		}).pipe(Effect.scoped, Effect.provide(world().layer), Effect.runPromise)
	})
})
