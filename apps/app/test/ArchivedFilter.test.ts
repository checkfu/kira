import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Router } from "effect/ui"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { archivedChoice } from "@kira/board/ChosenFilter"
import { Chosen } from "../src/FilterBar.ts"
import { IssuesPage } from "../src/IssuesPage.ts"
import { chosenOf } from "../src/ListAddress.ts"
import { AppRoute } from "../src/routes.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN: the filter's Archived said "Left out" or "Shown too", and had no way to list the archived
// issues alone: two of them among many were found by scrolling. Now it is one choice of three,
// in plain words: Hide archived, Show archived, Only archived.

/** The issue list as the shell draws it, opened with a filter in its address or none. */
const TheList = Html.component({
	name: "TheList",
	props: Schema.Struct({ chosen: Schema.optional(Chosen) }),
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
									props: {
										project: null,
										list: "all",
										layout: "list",
										...(h.props.chosen === undefined ? {} : { chosen: h.props.chosen }),
									},
								}),
						}),
				}),
		}),
})

const seeded = () =>
	world((board) => {
		board.issues.file({ id: "issue_a", title: "Still open" }, person(BEA, 2), "k1")
		board.issues.file({ id: "issue_b", title: "Put away" }, person(BEA, 2), "k2")
		board.issues.file({ id: "issue_c", title: "Also put away" }, person(BEA, 2), "k3")
		board.issues.edit("issue_b", "archived", false, true, person(BEA, 3), "a1")
		board.issues.edit("issue_c", "archived", false, true, person(BEA, 3), "a2")
	})

describe("the issue filter's archived choice", () => {
	it("offers three choices by name: Hide archived, Show archived, Only archived", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheList, {})
			yield* page.expect(Locator.text("Still open")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Filter" }))
			yield* page.click(HtmlLocator.role("menuitemcheckbox", { name: "Archived" }))
			for (const name of ["Hide archived", "Show archived", "Only archived"]) {
				yield* page.expect(HtmlLocator.role("menuitem", { name })).toExist()
			}
			yield* page.expect(HtmlLocator.role("menuitem", { name: "Left out" })).toBeAbsent()
			yield* page.expect(HtmlLocator.role("menuitem", { name: "Shown too" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	}, 30_000)

	it("Only archived lists the archived issues and no others, in its address", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheList, {})
			yield* page.expect(Locator.text("Still open")).toExist()
			yield* page.expect(Locator.text("Put away")).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Filter" }))
			yield* page.click(HtmlLocator.role("menuitemcheckbox", { name: "Archived" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Only archived" }))
			yield* page.expect(Locator.text("Put away")).toExist()
			yield* page.expect(Locator.text("Also put away")).toExist()
			yield* page.expect(Locator.text("Still open")).toBeAbsent()
			const narrowed = yield* Router.currentRoute(AppRoute)
			assert.deepStrictEqual([narrowed._tag, narrowed.search], ["Issues", { archived: "only" }])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	}, 30_000)

	it("Show archived lists both, and a view or link saved as 'shown' still reads as Show archived", async () => {
		const { layer } = seeded()
		// "shown" is what views and addresses held before there were three choices
		assert.strictEqual(archivedChoice(chosenOf({ archived: "shown" }).archived), "show")
		assert.strictEqual(archivedChoice([":none"]), "hide")
		assert.strictEqual(archivedChoice([]), "hide")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheList, { chosen: chosenOf({ archived: "shown" }) })
			yield* page.expect(Locator.text("Still open")).toExist()
			yield* page.expect(Locator.text("Put away")).toExist()
			yield* page.expect(Locator.text("Show archived")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	}, 30_000)
})
