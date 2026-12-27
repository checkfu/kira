import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { ANYWHERE } from "../src/KeysList.ts"
import { KeysSheet } from "../src/KeysSheet.ts"
import { Settings, SETTINGS_KEYS } from "../src/Settings.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { StageMessage, world } from "./world.ts"

// ⌘, (Ctrl+, off a Mac) opens Settings from any page, as it does in the apps people know; the
// keys sheet lists it with what works anywhere.

/** The rail's foot as the shell draws it: Settings, and the keys sheet beside it. */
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
			view: () =>
				ToastProvider(h, {
					props: {},
					view: () =>
						h.div.children(
							KeysSheet(h, { key: "keys", props: { page: "issues" } }),
							Settings(h, { key: "settings", props: { at: null } }),
						),
				}),
		}),
})

const settings = HtmlLocator.role("dialog", { name: "Settings" })

describe("the Settings key", () => {
	it("⌘, opens Settings, at its first section", async () => {
		const { layer } = world()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.expect(settings).toBeAbsent()
			yield* page.press(",", { code: "Comma", meta: true })
			yield* page.expect(settings).toExist()
			yield* page
				.expect(HtmlLocator.role("region", { name: "Appearance" }))
				.toHaveAttribute("tabindex", "0")
			yield* page.expect(HtmlLocator.role("heading", { name: "Appearance" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("is listed with what works anywhere, read from the table it is bound from", async () => {
		assert.deepStrictEqual(
			ANYWHERE.filter((entry) => entry.does === SETTINGS_KEYS.does).map((entry) => entry.keys),
			[["mod+,"]],
		)
		const { layer } = world()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.press("?")
			yield* page.expect(Locator.text(SETTINGS_KEYS.does)).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
