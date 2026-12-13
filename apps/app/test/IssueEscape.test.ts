import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { Router } from "effect/ui"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { IssuePage } from "../src/IssuePage.ts"
import { NowProvider } from "../src/Now.ts"
import { AppRoute } from "../src/routes.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { sampleFilePicker } from "../src/ui/uicontext/components/FilePicker.core.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// Escape on an issue's page, with nothing open and nothing being typed, goes back to where the
// issue was opened from.

const TheIssue = Html.component({
	name: "TheIssue",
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
						ToastProvider(h, {
							props: {},
							view: () => IssuePage(h, { key: "page", props: { number: 1 } }),
						}),
				}),
		}),
})

describe("Escape on an issue's page", () => {
	it("goes back to the list it was opened from", async () => {
		const { layer } = world((board) => {
			board.issues.file(
				{ id: "issue_a", title: "Fix the login", status: "todo" },
				person(BEA, 2),
				"k1",
			)
		})
		return Effect.gen(function* () {
			const router = yield* Router.Router
			yield* router.push(AppRoute.Issue({ params: { key: "KIR-1", slug: "fix-the-login" } }))
			const page = yield* HtmlPlay.make(TheIssue, {})
			yield* page.expect(Locator.text("Fix the login")).toExist()
			yield* page.press("Escape")
			yield* TestHost.settle
			const at = yield* Router.currentRoute(AppRoute)
			assert.strictEqual(at._tag, "Issues")
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(layer, sampleFilePicker())),
			Effect.runPromise,
		)
	})

	it("stays while the title is being typed in", async () => {
		const { layer } = world((board) => {
			board.issues.file(
				{ id: "issue_a", title: "Fix the login", status: "todo" },
				person(BEA, 2),
				"k1",
			)
		})
		return Effect.gen(function* () {
			const router = yield* Router.Router
			yield* router.push(AppRoute.Issue({ params: { key: "KIR-1", slug: "fix-the-login" } }))
			const page = yield* HtmlPlay.make(TheIssue, {})
			const title = HtmlLocator.label("Title")
			yield* page.focus(title)
			yield* page.press("Escape")
			// typed into a field, the key is the field's: nothing on the page answers it
			yield* page.expectIgnored()
			yield* TestHost.settle
			const at = yield* Router.currentRoute(AppRoute)
			assert.strictEqual(at._tag, "Issue")
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(layer, sampleFilePicker())),
			Effect.runPromise,
		)
	})
})
