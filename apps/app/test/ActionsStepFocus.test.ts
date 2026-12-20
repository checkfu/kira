import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { IssuesPage } from "../src/IssuesPage.ts"
import { chosenOf } from "../src/ListAddress.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN 2026-12-19 (KIR-1359): after a step of the Actions menu (P for Set priority…), focus was on
// the dialog, not its field, so the next list's keys did nothing.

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

describe("a step of the Actions menu", () => {
	it("keeps the keys in its field, so the next list's own keys choose", async () => {
		const { board, layer } = world((board) => {
			board.issues.file({ id: "issue_a", title: "First one" }, person(BEA, 2), "k1")
			board.issues.file({ id: "issue_b", title: "Second one" }, person(BEA, 3), "k2")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(AllIssues, {})
			yield* page.expect(Locator.text("First one")).toExist()
			yield* page.click(HtmlLocator.role("checkbox", { name: /First one/u }))
			yield* page.click(HtmlLocator.role("checkbox", { name: /Second one/u }))
			yield* page.click(HtmlLocator.role("button", { name: "Actions" }))
			yield* page.expect(HtmlLocator.role("combobox", { name: /Type a command/u })).toBeFocused()
			yield* page.press("p", { code: "KeyP" })
			yield* page.expect(HtmlLocator.role("combobox", { name: /priority/iu })).toBeFocused()
			yield* page.press("3", { code: "Digit3" })
			assert.deepStrictEqual(
				[board.issues.get("issue_a")?.priority, board.issues.get("issue_b")?.priority],
				["medium", "medium"],
			)
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	// SEEN 2026-12-19 (KIR-1159): a value chosen by its key or Enter was applied, but the menu stayed
	// open on its step; only a click closed it
	for (const [how, pick] of [
		["its number key", { key: "3", code: "Digit3" }],
		["Enter", { key: "Enter", code: "Enter" }],
	] as const) {
		it(`closes once a value is chosen with ${how}, as a click does`, async () => {
			const { board, layer } = world((board) => {
				board.issues.file({ id: "issue_a", title: "First one" }, person(BEA, 2), "k1")
				board.issues.file({ id: "issue_b", title: "Second one" }, person(BEA, 3), "k2")
			})
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(AllIssues, {})
				yield* page.expect(Locator.text("First one")).toExist()
				yield* page.click(HtmlLocator.role("checkbox", { name: /First one/u }))
				yield* page.click(HtmlLocator.role("checkbox", { name: /Second one/u }))
				yield* page.click(HtmlLocator.role("button", { name: "Actions" }))
				yield* page.press("p", { code: "KeyP" })
				const field = HtmlLocator.role("combobox", { name: /priority/iu })
				yield* page.expect(field).toBeFocused()
				if (pick.key === "Enter") {
					yield* page.type(field, "Medium")
				}
				yield* page.press(pick.key, { code: pick.code })
				yield* TestHost.settle
				assert.deepStrictEqual(
					[board.issues.get("issue_a")?.priority, board.issues.get("issue_b")?.priority],
					["medium", "medium"],
				)
				yield* page.expect(HtmlLocator.role("dialog")).toBeAbsent()
			}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
		})
	}
})
