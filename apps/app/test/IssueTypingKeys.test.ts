import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { Router } from "effect/ui"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { describe, it } from "vitest"
import { IssuePage } from "../src/IssuePage.ts"
import { NowProvider } from "../src/Now.ts"
import { AppRoute } from "../src/routes.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { sampleFilePicker } from "../src/ui/uicontext/components/FilePicker.core.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN by a tester on an issue's page: a click beside the description did not put the caret in
// it, and "alpha beta gamma" typed then opened the assignee picker on "a", the rest in its search.
// An issue's single-letter keys open its pickers; they must never take a key typed into the
// description, and a second key must not open another picker over the first.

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

const described = () =>
	world((board) => {
		board.issues.file(
			{ id: "issue_a", title: "Fix the login", status: "todo", description: "Some words" },
			person(BEA, 2),
			"k1",
		)
	})

const description = HtmlLocator.label("Description")
const assignee = HtmlLocator.label("Change assignee…")
const status = HtmlLocator.label("Change status…")

const opened = (layer: ReturnType<typeof described>["layer"]) =>
	Effect.gen(function* () {
		const router = yield* Router.Router
		yield* router.push(AppRoute.Issue({ params: { key: "KIR-1", slug: "fix-the-login" } }))
		const page = yield* HtmlPlay.make(TheIssue, {})
		yield* page.expect(Locator.text("Fix the login")).toExist()
		return page
	})

describe("an issue's letter keys and its description", () => {
	it("a press on the description puts the caret in it, and letters typed there stay there", () => {
		const { layer } = described()
		return Effect.gen(function* () {
			const page = yield* opened(layer)
			yield* page.click(Locator.attr("title", "Edit description"))
			yield* TestHost.settle
			yield* page.expect(description).toBeFocused()
			// "a" in the field is a letter, not the assignee key; nor "s" the status key
			yield* page.press("a")
			yield* page.expectIgnored()
			yield* page.press("s")
			yield* page.expectIgnored()
			yield* TestHost.settle
			yield* page.expect(assignee).toBeAbsent()
			yield* page.expect(status).toBeAbsent()
			yield* page.type(description, "Some words alpha beta gamma")
			yield* page.expect(description).toHaveValue("Some words alpha beta gamma")
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(layer, sampleFilePicker())),
			Effect.runPromise,
		)
	})

	it("with nothing focused, A opens the assignee picker and a second letter opens nothing over it", () => {
		const { layer } = described()
		return Effect.gen(function* () {
			const page = yield* opened(layer)
			yield* page.press("a")
			yield* TestHost.settle
			yield* page.expect(assignee).toExist()
			// the picker opens with the caret in its search, in A's own update (`focusOpened`): the
			// next letter is the search's, a letter of a name, never the page's S
			yield* page.expect(assignee).toBeFocused()
			yield* page.press("s")
			yield* TestHost.settle
			yield* page.expect(status).toBeAbsent()
			yield* page.expect(assignee).toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(layer, sampleFilePicker())),
			Effect.runPromise,
		)
	})
})
