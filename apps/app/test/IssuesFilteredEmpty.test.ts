import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Router } from "effect/ui"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { Chosen } from "../src/FilterBar.ts"
import { IssuesPage } from "../src/IssuesPage.ts"
import { chosenOf } from "../src/ListAddress.ts"
import { AppRoute } from "../src/routes.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A list a filter leaves empty says so, with the way back; the first-run words are for a
// workspace that truly has no issues.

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

describe("an issue list a filter leaves empty", () => {
	// SEEN: a filter with no matches said "No issues yet. An issue is one piece of work: file the first."
	it("says no issues match, and Clear filters brings them back", async () => {
		const { layer } = world((board) => {
			board.issues.file(
				{ id: "issue_a", title: "Still to do", status: "todo" },
				person(BEA, 2),
				"k1",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheList, { chosen: chosenOf({ status: "done" }) })
			yield* page.expect(Locator.text("No issues match these filters.")).toExist()
			yield* page.expect(Locator.text("No issues yet")).toBeAbsent()
			yield* page
				.expect(Locator.text("An issue is one piece of work: file the first."))
				.toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Clear filters" }))
			yield* page.expect(Locator.text("Still to do")).toExist()
			yield* page
				.expect(HtmlLocator.role("button", { name: "Remove the status filter" }))
				.toBeAbsent()
			const cleared = yield* Router.currentRoute(AppRoute)
			assert.deepStrictEqual([cleared._tag, cleared.search], ["Issues", {}])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("keeps the first-run words for a workspace with no issues and no filter", async () => {
		const { layer } = world()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheList, {})
			yield* page.expect(Locator.text("No issues yet")).toExist()
			yield* page.expect(Locator.text("An issue is one piece of work: file the first.")).toExist()
			yield* page.expect(Locator.text("No issues match these filters.")).toBeAbsent()
			yield* page.expect(HtmlLocator.role("button", { name: "Clear filters" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("filtering by no priority", () => {
	// KIR-1108: the Priority step listed only the four levels; by address the chip read "none"
	it("offers No priority beside the levels, and its chip says so", async () => {
		const { layer } = world((board) => {
			board.issues.file({ id: "issue_a", title: "Has one", priority: "high" }, person(BEA, 2), "k1")
			board.issues.file({ id: "issue_b", title: "Has none" }, person(BEA, 3), "k2")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheList, {})
			yield* page.click(HtmlLocator.role("button", { name: "Filter" }))
			yield* page.click(HtmlLocator.role("menuitemcheckbox", { name: "Priority" }))
			yield* page.click(HtmlLocator.role("menuitemcheckbox", { name: "No priority" }))
			yield* page.expect(Locator.text("Has none")).toExist()
			yield* page.expect(Locator.text("Has one")).toBeAbsent()
			yield* page.expect(Locator.text("No priority")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("names the none an address carries by the field's words", async () => {
		const { layer } = world(() => {})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheList, { chosen: chosenOf({ priority: "none" }) })
			yield* page.expect(Locator.text("No priority")).toExist()
			yield* page.expect(Locator.text("none")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
