import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { IssuesPage } from "../src/IssuesPage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN in a walk of the issue list: the Filter menu drew a digit at the end of each field and each
// value, as every other picker does, and typing one searched for it ("2" found "Title contains 2")
// where in a Status or Priority picker it picks. A digit typed into the empty search picks here too,
// in the fields and in a field's values.

const AllIssues = Html.component({
	name: "AllIssues",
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
							view: () =>
								h.div.children(
									IssuesPage(h, {
										key: "page",
										props: { project: null, list: "all", layout: "list" },
									}),
								),
						}),
				}),
		}),
})

describe("a digit typed into the Filter menu", () => {
	it("picks the field it is drawn beside, then the value: priority, then Urgent", async () => {
		const { layer } = world((board) => {
			board.issues.file(
				{ id: "a", title: "Fix the login", priority: "urgent" },
				person(BEA, 2),
				"k1",
			)
			board.issues.file(
				{ id: "b", title: "Mend the logout", priority: "low" },
				person(BEA, 3),
				"k2",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(AllIssues, {})
			yield* page.expect(Locator.text("Mend the logout")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Filter" }))
			// Priority is the second field
			yield* page.type(HtmlLocator.label("Filter by…"), "2")
			yield* page.expect(HtmlLocator.role("menuitemcheckbox", { name: "Urgent" })).toExist()
			// Is not is the first value, No priority the second, Urgent the third
			yield* page.type(HtmlLocator.label("Priority is…"), "3")
			yield* page.expect(Locator.text("Mend the logout")).toBeAbsent()
			yield* page.expect(Locator.text("Fix the login")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("is a search still when it is not the first character, or no choice has the digit", async () => {
		const { layer } = world((board) => {
			board.issues.file({ id: "a", title: "Fix the login" }, person(BEA, 2), "k1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(AllIssues, {})
			yield* page.expect(Locator.text("Fix the login")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Filter" }))
			yield* page.type(HtmlLocator.label("Filter by…"), "pr2")
			yield* page.expect(HtmlLocator.role("menuitemcheckbox", { name: "Urgent" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
