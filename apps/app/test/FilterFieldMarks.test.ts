import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { Chosen } from "../src/FilterBar.ts"
import { IssuesPage } from "../src/IssuesPage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN in a look across the apps: the Filter menu's list of fields (Status, Priority, Assignee…)
// drew a check box on each, though a field is opened, not ticked. A field draws none, with a
// chevron for where it leads; the values inside a field keep their boxes, and the menu stays open
// for the next pick.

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

/** The menu row named `name`, as drawn. */
const rowOf = (name: string) => {
	let found: ReadonlyArray<Locator.Node> = []
	const locator = Locator.make(name, (root) => {
		const all = Locator.all(root, HtmlLocator.role("menuitemcheckbox", { name }))
		found = all
		return all
	})
	return { locator, text: () => found.map((node) => Locator.textOf(node)).join("") }
}

describe("the issue filter's menu", () => {
	it("draws no box on a field, and a box on each of a field's values", async () => {
		const { layer } = world((board) => {
			board.issues.file({ id: "issue_a", title: "Still open" }, person(BEA, 2), "k1")
		})
		const status = rowOf("Status")
		const todo = rowOf("Todo")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheList, {})
			yield* page.expect(Locator.text("Still open")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Filter" }))
			yield* page.expect(status.locator).toHaveCount(1)
			// a field is opened: no box, so no tick drawn in one
			assert.notInclude(status.text(), "✓")
			yield* page.click(status.locator)
			yield* page.expect(todo.locator).toHaveCount(1)
			// a value is ticked: its box is there
			assert.include(todo.text(), "✓")
			// and a pick leaves the menu open for the next
			yield* page.click(todo.locator)
			yield* page.expect(todo.locator).toHaveCount(1)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	}, 30_000)
	// typing in the field list finds a value of any field at once: "Status › Todo"
	it("finds a value by typing and applies it in its own field", async () => {
		const { layer } = world((board) => {
			board.issues.file(
				{ id: "issue_a", title: "Still open", status: "todo" },
				person(BEA, 2),
				"k1",
			)
			board.issues.file(
				{ id: "issue_b", title: "Done and gone", status: "done" },
				person(BEA, 2),
				"k2",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheList, {})
			yield* page.expect(Locator.text("Done and gone")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Filter" }))
			yield* page.type(HtmlLocator.label("Filter by…"), "todo")
			yield* page.click(HtmlLocator.role("menuitemcheckbox", { name: "Status › Todo" }))
			yield* TestHost.settle
			// the filter holds, the list is narrowed, and the menu has closed
			yield* page.expect(Locator.text("Done and gone")).toBeAbsent()
			yield* page
				.expect(HtmlLocator.role("button", { name: "Change the status filter: Todo" }))
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// words typed in the field list are the title's: "Title contains “gone”"
	it("keeps issues whose title holds the words typed", async () => {
		const { layer } = world((board) => {
			board.issues.file({ id: "issue_a", title: "Still open" }, person(BEA, 2), "k1")
			board.issues.file({ id: "issue_b", title: "Done and gone" }, person(BEA, 2), "k2")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheList, {})
			yield* page.expect(Locator.text("Still open")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Filter" }))
			yield* page.type(HtmlLocator.label("Filter by…"), "gone")
			yield* page.click(HtmlLocator.role("menuitemcheckbox", { name: "Title contains “gone”" }))
			yield* TestHost.settle
			yield* page.expect(Locator.text("Still open")).toBeAbsent()
			yield* page
				.expect(HtmlLocator.role("button", { name: "Change the title filter: contains “gone”" }))
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// any field may be turned round: "is not"
	it("turns a field round, and the list keeps the rest", async () => {
		const { layer } = world((board) => {
			board.issues.file(
				{ id: "issue_a", title: "Still open", status: "todo" },
				person(BEA, 2),
				"k1",
			)
			board.issues.file(
				{ id: "issue_b", title: "Done and gone", status: "done" },
				person(BEA, 2),
				"k2",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheList, {})
			yield* page.expect(Locator.text("Done and gone")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Filter" }))
			yield* page.type(HtmlLocator.label("Filter by…"), "done")
			yield* page.click(HtmlLocator.role("menuitemcheckbox", { name: "Status › Done" }))
			yield* TestHost.settle
			// what it keeps is only the done one; reopened at its field, turned round
			yield* page.expect(Locator.text("Still open")).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Change the status filter: Done" }))
			yield* page.click(HtmlLocator.role("menuitemcheckbox", { name: "Is not" }))
			yield* TestHost.settle
			yield* page.expect(Locator.text("Done and gone")).toBeAbsent()
			yield* page.expect(Locator.text("Still open")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
