import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { changeOf, estimateField } from "../src/fields.ts"
import { pickedChange } from "../src/IssuePickers.ts"
import { IssuesPage } from "../src/IssuesPage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// Points: 1, 2, 3, 5 or 8 on an issue, picked where its other fields are, shown as a column, and
// added up on a group's heading.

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

describe("an issue's points as a field", () => {
	it("are the plain points, each a choice, with none as the way to clear them", () => {
		assert.deepStrictEqual(
			estimateField.options?.map((option) => option.value),
			["1", "2", "3", "5", "8"],
		)
		assert.deepStrictEqual(changeOf("estimate", "5"), { estimate: 5 })
		assert.deepStrictEqual(changeOf("estimate", null), { estimate: null })
		assert.isUndefined(changeOf("estimate", "4"))
		// what the issue's page picks, with its own word for none
		assert.deepStrictEqual(pickedChange("estimate", "8"), { estimate: 8 })
		assert.deepStrictEqual(pickedChange("estimate", ":none"), { estimate: null })
	})
})

describe("points on the issue list", () => {
	it("are added up on each group's heading, and left off with the column", async () => {
		const { layer } = world((board) => {
			board.issues.file(
				{ id: "a", title: "Small", status: "todo", estimate: 3 },
				person(BEA, 2),
				"k1",
			)
			board.issues.file(
				{ id: "b", title: "Bigger", status: "todo", estimate: 5 },
				person(BEA, 3),
				"k2",
			)
			board.issues.file({ id: "c", title: "Unsized", status: "todo" }, person(BEA, 4), "k3")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(AllIssues, {})
			yield* page.expect(Locator.text("Unsized")).toExist()
			yield* page.expect(Locator.text("8 pts")).toExist()
			// Display's property pill takes the column off, and the sum with it
			yield* page.click(HtmlLocator.role("button", { name: "Display" }))
			yield* page.click(
				Locator.inside(
					HtmlLocator.role("group", { name: "Display properties" }),
					HtmlLocator.role("button", { name: "Estimate" }),
				),
			)
			yield* TestHost.settle
			yield* page.expect(Locator.text("8 pts")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
