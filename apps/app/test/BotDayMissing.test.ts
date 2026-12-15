import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { Changes } from "../src/bots/Changes.ts"
import { BotsPage } from "../src/BotsPage.ts"
import { DialogFrame } from "../src/ui/uicontext/components/Dialog.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { BEA, world } from "./world.ts"

// The address of a bot's day, typed wrong or kept too long: SEEN as an empty page with no name.

const BOT = `agent_${"0".repeat(32)}`

/** The page as the app holds it: in the reader's language. */
const TheDay = Html.component({
	name: "TheDay",
	props: Schema.Struct({ bot: Schema.String, day: Schema.String }),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		LocaleProvider(h, {
			props: { locale: "en" },
			view: () =>
				ToastProvider(h, {
					props: {},
					view: () =>
						BotsPage(h, { key: "page", props: { shows: { _tag: "Session", ...h.props } } }),
				}),
		}),
})

describe("a bot's day that is not there", () => {
	for (const [what, bot, day] of [
		["a bot that can't be one", "agent_nobody", "2026-01-02"],
		["a day that isn't written as one", BOT, "soon"],
		["a day no month has", BOT, "2026-13-45"],
	] as const) {
		it(`says there is no such session: ${what}`, async () => {
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(TheDay, { bot, day })
				yield* page.expect(Locator.text("There's no such session")).toExist()
			}).pipe(Effect.scoped, Effect.provide(world().layer), Effect.runPromise)
		})
	}

	it("says nothing was changed on a day the bot changed nothing, and no more", () => {
		Effect.runSync(
			Effect.scoped(
				Effect.map(
					HtmlScene.make(Changes, { shows: { _tag: "Session", bot: BOT, day: "2026-01-02" } }),
					(scene) =>
						scene
							.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
							.loaded("people", [])
							.loaded("bots", [])
							.loaded("projects", [])
							.loaded("hosted", [])
							.loaded("shared", [])
							.loaded("sessions", [])
							.loaded("changes", [])
							.expectMount(DialogFrame({}))
							.expect(Locator.text("No changes that day"))
							.toExist()
							.expect(Locator.text("Everything this bot changed that day."))
							.toBeAbsent()
							.expect(HtmlLocator.role("link", { name: "All sessions" }))
							.toExist(),
				),
			),
		)
	})
})
