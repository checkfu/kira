import * as stylex from "@stylexjs/stylex"
import { Effect } from "effect"
import { Command, Router } from "effect/ui"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { AppRoute } from "../src/routes.ts"
import { InView, Settings } from "../src/Settings.ts"
import { DialogFrame } from "../src/ui/uicontext/components/Dialog.ts"
import { sx } from "../src/ui/uicontext/components/Sx.ts"

// Settings has a way out in sight: a close button at its top end, which goes back to where the
// person came from, or home when Settings was where they came in.

const close = HtmlLocator.role("button", { name: "Close settings" })
const ME = { email: "bea@example.com", name: "Bea", prefix: "KIR" }

// On a phone the sections are one row that scrolls along the top, and the close button sits at
// its end. StyleX writes one class per declaration, so the same declaration here is the same class.
const NARROW = "@media (max-width: 639px)"
const expected = stylex.create({
	// the row stops short of the button (12 from the edge, 44 wide), so no section slides under it
	clear: { marginInlineEnd: { default: 0, [NARROW]: 56 } },
})

/** Settings' sections, when they keep clear of the close button on a phone. */
const clearOfClose = Locator.make("sections clear of the close button", (root) =>
	Locator.all(root, HtmlLocator.role("navigation", { name: "Settings" })).filter((node) => {
		const has = new Set(String(node.attrs?.["class"] ?? "").split(/\s+/u))
		return String(sx(expected.clear).class ?? "")
			.split(/\s+/u)
			.every((one) => has.has(one))
	}),
)

describe("Settings' close button", () => {
	// SEEN by a tester: Settings had no way out to be seen, only Escape or a press beside it
	it("goes back where Settings was opened from, by a link in the app", () => {
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(Settings, { at: null }), (s) => {
					s.loaded("me", ME)
						.loaded("preferences", { keys: {} })
						.expectMount(DialogFrame({}))
						.expectMount(InView({ section: "appearance" }))
						.props({ at: "members" })
						.click(close)
						.expectExact(Router.Back.make({}).pipe(Command.asNoop))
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
						.loaded("preferences", { keys: {} })
						.expectMount(DialogFrame({}))
						.expectMount(InView({ section: "members" }))
						.click(close)
						.expectExact(Router.push(AppRoute, AppRoute.Issues()).pipe(Command.asNoop))
						.resolve(Router.Push, "navigated")
				}),
			),
		)
	})

	// KIR-1116: Import's and Labels' links changed the page behind, and Settings stayed on top of it
	it("closes when a link in it leaves for another page, opened by a link", () => {
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(Settings, { at: null, page: "/" }), (s) => {
					s.loaded("me", ME)
						.loaded("preferences", { keys: {} })
						.expectMount(DialogFrame({}))
						.expectMount(InView({ section: "appearance" }))
						.props({ at: "labels", page: "/settings/labels" })
						.expect(HtmlLocator.role("navigation", { name: "Settings" }))
						.toExist()
						.props({ at: null, page: "/automations/new" })
						.expect(HtmlLocator.role("navigation", { name: "Settings" }))
						.toBeAbsent()
				}),
			),
		)
	})

	it("closes when it was opened by its address and a link leaves it", () => {
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(Settings, { at: "import", page: "/settings/import" }), (s) => {
					s.loaded("me", ME)
						.loaded("preferences", { keys: {} })
						.expectMount(DialogFrame({}))
						.expectMount(InView({ section: "import" }))
						.props({ at: null, page: "/bots/import/x" })
						.expect(HtmlLocator.role("navigation", { name: "Settings" }))
						.toBeAbsent()
				}),
			),
		)
	})

	// SEEN at a phone's width: the close button sat over the last section in the row (Import)
	it("keeps the row of sections clear of it on a phone", () => {
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(Settings, { at: "members" }), (s) => {
					s.loaded("me", ME)
						.loaded("preferences", { keys: {} })
						.expectMount(DialogFrame({}))
						.expectMount(InView({ section: "members" }))
						.expect(clearOfClose)
						.toExist()
				}),
			),
		)
	})
})
