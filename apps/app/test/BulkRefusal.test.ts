import { Refused } from "@kira/board/Refused"
import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { bulkRefusal, IssuesPage } from "../src/IssuesPage.ts"
import { EditIssue } from "../src/Kira.ts"
import { chosenOf } from "../src/ListAddress.ts"
import { NowProvider } from "../src/Now.ts"
import { accepted, pending, refused } from "../src/ui/uicontext/components/domain/Outcome.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A change made to several issues from the actions, refused by the board: the page says how many
// were not changed, and why. Before, the rows stayed as they were and nothing was said.

const WHY = "Not now."
const down = () => Effect.fail(new Refused({ tag: "Unavailable", message: WHY }))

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
									props: { project: null, list: "all", layout: "list", chosen: chosenOf({}) },
								}),
						}),
				}),
		}),
})

describe("a change to several issues that the board refused", () => {
	it("is said on the page: how many were not changed, and why", async () => {
		const { board, layer } = world((board) => {
			board.issues.file({ id: "issue_a", title: "First one" }, person(BEA, 2), "k1")
			board.issues.file({ id: "issue_b", title: "Second one" }, person(BEA, 3), "k2")
		})
		const services = Layer.merge(withOutside(layer), EditIssue.toLayer(Effect.succeed(down)))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(AllIssues, {})
			yield* TestHost.settle
			yield* page.expect(Locator.text("First one")).toExist()
			// both picked, then archived from the actions
			yield* page.click(HtmlLocator.role("checkbox", { name: /First one/u }))
			yield* page.click(HtmlLocator.role("checkbox", { name: /Second one/u }))
			yield* page.click(HtmlLocator.role("button", { name: "Actions" }))
			yield* page.click(HtmlLocator.role("option", { name: /Archive 2 issues/u }))
			yield* TestHost.settle
			assert.isFalse(board.issues.get("issue_a")?.archived)
			yield* page
				.expect(HtmlLocator.role("alert"))
				.toHaveText(`2 of 2 issues were not changed. ${WHY}`)
		}).pipe(Effect.scoped, Effect.provide(services), Effect.runPromise)
	})

	it("a hint letter held with Cmd or Ctrl chooses nothing: the issues stay as they were", async () => {
		const { board, layer } = world((board) => {
			board.issues.file({ id: "issue_a", title: "First one" }, person(BEA, 2), "k1")
			board.issues.file({ id: "issue_b", title: "Second one" }, person(BEA, 3), "k2")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(AllIssues, {})
			yield* TestHost.settle
			yield* page.click(HtmlLocator.role("checkbox", { name: /First one/u }))
			yield* page.click(HtmlLocator.role("checkbox", { name: /Second one/u }))
			yield* page.click(HtmlLocator.role("button", { name: "Actions" }))
			const field = Locator.tag("input").pipe(
				Locator.and(Locator.attr("placeholder", "Type a command or search…")),
			)
			// Cmd+I is not "Assign to me"
			yield* page.keydown(field, "i", { meta: true })
			yield* page.expectIgnored()
			yield* page.keydown(field, "i", { ctrl: true })
			yield* page.expectIgnored()
			yield* TestHost.settle
			assert.isNull(board.issues.get("issue_a")?.assignee ?? null)
			// the palette is still open
			yield* page.expect(HtmlLocator.role("option", { name: /Archive 2 issues/u })).toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("says nothing while it is on its way, when all was kept, or after a later edit", () => {
		const a = "bulk:issue_a:0"
		const b = "bulk:issue_b:0"
		assert.isNull(bulkRefusal([]))
		assert.isNull(bulkRefusal([pending(a), refused(b, WHY)]))
		assert.isNull(bulkRefusal([accepted(a), accepted(b)]))
		assert.strictEqual(
			bulkRefusal([accepted(a), refused(b, WHY)]),
			`1 of 2 issues were not changed. ${WHY}`,
		)
		assert.strictEqual(bulkRefusal([refused(a, WHY)]), `This issue was not changed. ${WHY}`)
		assert.strictEqual(
			bulkRefusal([refused(a, WHY), refused(b, "Gone.")]),
			`2 of 2 issues were not changed. The first: ${WHY}`,
		)
		// an edit made after it in the list: the list says its own
		assert.isNull(bulkRefusal([refused(a, WHY), accepted("list:1")]))
		// an earlier change's refusals are not counted with a later change's
		assert.isNull(bulkRefusal([refused(a, WHY), accepted("bulk:issue_a:1")]))
	})
})
