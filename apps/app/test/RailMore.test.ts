import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { RailMore } from "../src/RailMore.ts"
import { DialogFrame } from "../src/ui/uicontext/components/Dialog.ts"
import { Settings, InView } from "../src/Settings.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { StageMessage, world } from "./world.ts"

// A phone's bottom bar keeps Home, Inbox, Chat and Search; More opens a sheet with the rest.

const InDocs = Html.component({
	name: "InDocs",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		LocaleProvider(h, {
			props: { locale: "en", labels: KIRA_WORDS },
			view: () => RailMore(h, { key: "more", props: { current: "docs" } }),
		}),
})

const more = HtmlLocator.role("button", { name: "More places" })
const sheet = HtmlLocator.role("navigation", { name: "More places" })

describe("a phone's More", () => {
	it("lists the sections the bar has no room for, then Settings and the account", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(InDocs, {})
			// the page is in one of them: More stands for it on the bar
			yield* page.expect(more).toHaveAttribute("aria-current", "page")
			yield* page.click(more)
			for (const name of ["Docs", "Designs", "Code", "Automations", "Bots", "Settings"]) {
				yield* page.expect(Locator.inside(sheet, HtmlLocator.role("link", { name }))).toExist()
			}
			// what the bar keeps is not repeated
			yield* page
				.expect(Locator.inside(sheet, HtmlLocator.role("link", { name: "Chat" })))
				.toBeAbsent()
			yield* page
				.expect(Locator.inside(sheet, HtmlLocator.role("link", { name: "Docs" })))
				.toHaveAttribute("aria-current", "page")
			yield* page
				.expect(Locator.inside(sheet, HtmlLocator.role("link", { name: "Settings" })))
				.toHaveAttribute("href", "/settings")
		}).pipe(Effect.scoped, Effect.provide(world().layer), Effect.runPromise)
	})

	it("closes once one is picked, as the link takes the reader there", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(InDocs, {})
			yield* page.click(more)
			yield* page.click(Locator.inside(sheet, HtmlLocator.role("link", { name: "Code" })))
			yield* page.expect(sheet).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(world().layer), Effect.runPromise)
	})
})

describe("Settings opened by an address that comes after it is drawn", () => {
	it("opens at the section named, as More's link to it does", () => {
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(Settings, { at: null }), (s) => {
					s.loaded("me", { email: "bea@example.com", name: "Bea", prefix: "KIR" })
						.loaded("preferences", { keys: {} })
						.expectMount(DialogFrame({}))
						.expectMount(InView({ section: "appearance" }))
						.expect(HtmlLocator.role("navigation", { name: "Settings" }))
						.toBeAbsent()
						.loaded("preferences", { keys: {} })
						.props({ at: "members" })
						.expect(HtmlLocator.role("button", { name: "Members" }))
						.toHaveAttribute("aria-current", "page")
						// SEEN: the dialog's first focus was the list's first section, not the one opened:
						// the current section alone asks for it
						.expect(HtmlLocator.role("button", { name: "Members" }))
						.toHaveAttribute("autofocus", "")
						.expect(Locator.attr("autofocus"))
						.toHaveCount(1)
				}),
			),
		)
	})
})
