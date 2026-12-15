import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { IssuePage } from "../src/IssuePage.ts"
import { ON_AN_ISSUE } from "../src/KeysSheet.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN in a bug bash: on an issue's page S, P, A and M opened their pickers but L did nothing; the
// labels were reached only by the pointer. L opens the labels picker, and the keys sheet says so.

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
						Toaster(h, { children: [IssuePage(h, { key: "page", props: { number: 1 } })] }),
				}),
		}),
})

describe("L on an issue's page", () => {
	it("opens the labels picker, with Bug to pick", async () => {
		const { layer } = world((board) => {
			board.labels.create({ id: "l_bug", name: "Bug", color: "red" }, person(BEA, 1), "l1")
			board.issues.file({ id: "issue_a", title: "Ship it" }, person(BEA, 2), "k1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheIssue, {})
			yield* page.expect(HtmlLocator.role("button", { name: "Status: Backlog" })).toExist()
			yield* page.press("l", { code: "KeyL" })
			yield* TestHost.settle
			yield* page.expect(HtmlLocator.role("menuitemcheckbox", { name: "Bug" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("is in the keys sheet, from the table the page binds", () => {
		assert.deepStrictEqual(
			ON_AN_ISSUE.find((entry) => entry.keys.includes("l"))?.does,
			"Change its labels",
		)
	})
})
