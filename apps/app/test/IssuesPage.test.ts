import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { IssuesPage } from "../src/IssuesPage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// The issue list on a real board in memory, driven as a person drives it:
// what it reads is what the board holds, and what it files is in the board after.

/** The issue list as the shell draws it: under the words, the clock and the toasts. */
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

describe("the issue list", () => {
	it("shows the board's issues and files a new one into it", async () => {
		const { board, layer } = world((board) => {
			board.issues.file({ id: "issue_a", title: "Already here" }, person(BEA, 2), "k1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(AllIssues, {})
			yield* page.expect(Locator.text("Already here")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "New issue" }))
			yield* page.type(HtmlLocator.label("Issue title"), "Ship it")
			yield* page.click(HtmlLocator.role("button", { name: "Create issue" }))
			yield* page.expect(Locator.text("Ship it")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(
			board.issues
				.list({}, { take: 10 })
				.entries.map((issue) => issue.title)
				.sort(),
			["Already here", "Ship it"],
		)
	})

	it("files into a status from the plus on that status's header", async () => {
		const { board, layer } = world((board) => {
			board.issues.file(
				{ id: "issue_a", title: "Being done", status: "in_progress" },
				person(BEA, 2),
				"k1",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(AllIssues, {})
			yield* page.expect(Locator.text("Being done")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "New issue in In Progress" }))
			yield* page.type(HtmlLocator.label("Issue title"), "Beside it")
			yield* page.click(HtmlLocator.role("button", { name: "Create issue" }))
			yield* page.expect(Locator.text("Beside it")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(
			board.issues
				.list({}, { take: 10 })
				.entries.map((issue) => `${issue.title}: ${issue.status}`)
				.sort(),
			["Being done: in_progress", "Beside it: in_progress"],
		)
	})
})
