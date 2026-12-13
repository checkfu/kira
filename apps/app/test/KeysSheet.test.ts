import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { describe, it } from "vitest"
import { KeysSheet } from "../src/KeysSheet.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { StageMessage, world } from "./world.ts"

const Stage = Html.component({
	name: "Stage",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		LocaleProvider(h, {
			props: { locale: "en", labels: KIRA_WORDS },
			view: () => KeysSheet(h, { key: "keys" }),
		}),
})

describe("?, from any page", () => {
	it("shows the keys: anywhere, in a list, on an issue", async () => {
		const { layer } = world()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.expect(HtmlLocator.role("dialog", { name: "Keyboard shortcuts" })).toBeAbsent()
			yield* page.press("?")
			yield* TestHost.settle
			yield* page.expect(HtmlLocator.role("dialog", { name: "Keyboard shortcuts" })).toExist()
			yield* page.expect(Locator.text("New issue; inside a project, in that project")).toExist()
			yield* page.expect(Locator.text("Open the issue")).toExist()
			yield* page.expect(Locator.text("Back to where you opened it from")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
