import { Effect } from "effect"
import { Command, Router } from "effect/ui"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { describe, it } from "vitest"
import { AppRoute } from "../src/routes.ts"
import { InView, Settings, SettingsMessage } from "../src/Settings.ts"
import { DialogFrame } from "../src/ui/uicontext/components/Dialog.ts"

// Settings has a way out in sight: a close button at its top end, which goes back to where the
// person came from, or home when Settings was where they came in.

const close = HtmlLocator.role("button", { name: "Close settings" })
const ME = { email: "bea@example.com", name: "Bea", prefix: "KIR" }
const gone = Command.as(SettingsMessage.Noop())

describe("Settings' close button", () => {
	// SEEN by a tester: Settings had no way out to be seen, only Escape or a press beside it
	it("goes back where Settings was opened from, by a link in the app", () => {
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(Settings, { at: null }), (s) => {
					s.loaded("me", ME)
						.expectMount(DialogFrame({}))
						.expectMount(InView({ section: "appearance" }))
						.props({ at: "members" })
						.click(close)
						.expectExact(Router.Back.make({}).pipe(gone))
						.resolve(Router.Back, "navigated")
						.expect(HtmlLocator.role("navigation", { name: "Settings" }))
						.toBeAbsent()
				}),
			),
		)
	})

	it("goes home when Settings was the page the person came in on", () => {
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(Settings, { at: "members" }), (s) => {
					s.loaded("me", ME)
						.expectMount(DialogFrame({}))
						.expectMount(InView({ section: "members" }))
						.click(close)
						.expectExact(Router.push(AppRoute, AppRoute.Issues()).pipe(gone))
						.resolve(Router.Push, "navigated")
				}),
			),
		)
	})
})
