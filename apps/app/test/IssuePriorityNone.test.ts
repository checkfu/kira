import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { Router } from "effect/ui"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { IssuePage } from "../src/IssuePage.ts"
import { IssuesPage } from "../src/IssuesPage.ts"
import { NowProvider } from "../src/Now.ts"
import { AppRoute } from "../src/routes.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { sampleFilePicker } from "../src/ui/uicontext/components/FilePicker.core.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// An issue's priority on its page, on a real board in memory: one set can be cleared from its own
// menu, by a "No priority" row marked as the property is while it has none.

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

/** The issue list as the shell draws it. */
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
								IssuesPage(h, {
									key: "page",
									props: { project: null, list: "all", layout: "list" },
								}),
						}),
				}),
		}),
})

/** A row's priority cell, by what it says. */
const priorityCell = HtmlLocator.role("gridcell", { name: /^Priority: /u })

describe("an issue's priority on its page", () => {
	// SEEN in a browser: an issue with no priority offered Urgent, High, Medium and Low, and
	// nothing said which it had
	it("lists No priority first even while none is set, marked as the one it has", async () => {
		const { layer } = world((board) => {
			board.issues.file({ id: "issue_a", title: "Login breaks" }, person(BEA, 2), "k1")
		})
		await Effect.gen(function* () {
			const router = yield* Router.Router
			yield* router.push(AppRoute.Issue({ params: { key: "KIR-1", slug: "login-breaks" } }))
			const page = yield* HtmlPlay.make(TheIssue, {})
			yield* page.click(HtmlLocator.role("button", { name: "Priority: No priority" }))
			const none = HtmlLocator.role("menuitem", { name: "No priority" })
			yield* page.expect(HtmlLocator.role("menuitem")).toHaveCount(5)
			yield* page.expect(none).toHaveAttributes({ "aria-current": "true" })
			yield* page
				.expect(HtmlLocator.role("menuitem", { name: "High" }))
				.toHaveAttributes({ "aria-current": false })
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(layer, sampleFilePicker())),
			Effect.runPromise,
		)
	})

	it("is cleared from its menu's first row, No priority, with the mark an empty one shows", async () => {
		const { layer, board } = world((board) => {
			board.issues.file({ id: "issue_a", title: "Login breaks" }, person(BEA, 2), "k1")
			board.issues.edit("issue_a", "priority", "none", "high", person(BEA, 3), "k2")
		})
		await Effect.gen(function* () {
			const router = yield* Router.Router
			yield* router.push(AppRoute.Issue({ params: { key: "KIR-1", slug: "login-breaks" } }))
			const page = yield* HtmlPlay.make(TheIssue, {})
			yield* page.click(HtmlLocator.role("button", { name: "Priority: High" }))
			const none = HtmlLocator.role("menuitem", { name: "No priority" })
			yield* page.expect(HtmlLocator.role("menuitem")).toHaveCount(5)
			yield* page
				.expect(Locator.inside(HtmlLocator.role("menu"), Locator.tag("svg")))
				.toHaveCount(5)
			// the three dots the property shows with none
			yield* page.expect(Locator.inside(none, Locator.tag("svg"))).toHaveCount(1)
			yield* page.expect(Locator.inside(none, Locator.tag("rect"))).toHaveCount(3)
			yield* page.click(none)
			yield* TestHost.settle
			yield* page.expect(HtmlLocator.role("button", { name: "Priority: No priority" })).toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(layer, sampleFilePicker())),
			Effect.runPromise,
		)
		assert.strictEqual(board.issues.get("issue_a")?.priority, "none")
	})

	// SEEN in a browser: on an issue with no priority the list's priority menu offered Urgent to Low
	// and no "No priority"; the menu on the issue's page already did. One rule for both menus
	it("in the list too, lists No priority first while none is set, marked as the one it has", async () => {
		const { layer } = world((board) => {
			board.issues.file({ id: "issue_a", title: "Login breaks" }, person(BEA, 2), "k1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(AllIssues, {})
			yield* page.expect(Locator.text("Login breaks")).toExist()
			yield* page.click(priorityCell)
			const none = HtmlLocator.role("menuitem", { name: "No priority" })
			yield* page.expect(HtmlLocator.role("menuitem")).toHaveCount(5)
			yield* page.expect(none).toHaveAttributes({ "aria-current": "true" })
			yield* page
				.expect(HtmlLocator.role("menuitem", { name: "High" }))
				.toHaveAttributes({ "aria-current": false })
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("in the list, is cleared from its menu's No priority row", async () => {
		const { layer, board } = world((board) => {
			board.issues.file({ id: "issue_a", title: "Login breaks" }, person(BEA, 2), "k1")
			board.issues.edit("issue_a", "priority", "none", "high", person(BEA, 3), "k2")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(AllIssues, {})
			yield* page.expect(Locator.text("Login breaks")).toExist()
			yield* page.click(priorityCell)
			yield* page.click(HtmlLocator.role("menuitem", { name: "No priority" }))
			yield* TestHost.settle
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(board.issues.get("issue_a")?.priority, "none")
	})
})
