import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { describe, it } from "vitest"
import { DocPage } from "../src/DocPage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN by a tester: archived, a doc dropped its code block's language label and the bar's
// Comments, so the page shifted between live and archived. Both stay, read only: the label
// reads as the live editor's list does ("Plain text" with none), and Comments opens the thread
// to read.

const TheDoc = Html.component({
	name: "TheDoc",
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
								DocPage(h, { key: "page", props: { id: "doc_a", site: "https://kira.test" } }),
						}),
				}),
		}),
})

describe("an archived doc", () => {
	it("keeps its code blocks' language labels and the bar's Comments", async () => {
		const { layer } = world((board) => {
			board.docs.create(
				{
					id: "doc_a",
					title: "Plan",
					text: "Words.\n\n```\nlet a = 1\n```\n\n```ts\nconst b = 2\n```\n",
				},
				person(BEA, 2),
				"k1",
			)
			board.docs.edit("doc_a", "archived", false, true, person(BEA, 3), "k2")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			yield* page.expect(Locator.text("This doc is archived.")).toExist()
			yield* page.expect(Locator.text("let a = 1")).toExist()
			yield* page.expect(Locator.text("TypeScript")).toExist()
			yield* page.expect(Locator.text("Plain text")).toExist()
			const comments = HtmlLocator.role("button", { name: "Comments" })
			yield* page.expect(comments).toExist()
			yield* page.click(comments)
			yield* TestHost.settle
			yield* page.expect(HtmlLocator.role("heading", { name: "Comments" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})
