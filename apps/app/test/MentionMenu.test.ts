import type { Board } from "@kira/board/Board"
import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { describe, it } from "vitest"
import { DocPage } from "../src/DocPage.ts"
import { NowProvider } from "../src/Now.ts"
import { AttachEditor } from "../src/ui/uicontext/components/EditorMount.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// What `@` offers in a doc's text: people, issues and docs, by name.

/** The doc's page as the shell draws it: under the words, the clock and the toasts. */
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

/** "@" typed in the doc's text, then `query`. */
const typedAt = (query: string) => ({
	_tag: "Triggered" as const,
	trigger: { kind: "mention" as const, block: "b1", from: 0, query },
})

/** A member who joined when invited. */
const joined = (board: Board, email: string, name: string, at: number) => {
	board.people.invite(email, person(BEA, at))
	board.people.join(email, name, person(email, at + 1))
}

describe("the @ menu in a doc", () => {
	// SEEN: every person in the menu had their full address under their name
	it("offers people by name, and an address only to tell two of one name apart", async () => {
		const { layer } = world((board) => {
			joined(board, "cy@example.com", "Cy", 2)
			joined(board, "dee@example.com", "Dee", 4)
			joined(board, "dee@elsewhere.example", "Dee", 6)
			board.docs.create({ id: "doc_a", title: "Plan", text: "Words.\n" }, person(BEA, 8), "k1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			yield* page.expect(Locator.text("Words.")).toExist()
			yield* page.mounted(AttachEditor, { _tag: "Live" })
			yield* page.mounted(AttachEditor, typedAt(""))
			yield* TestHost.settle
			yield* page.expect(Locator.text("Cy")).toExist()
			yield* page.expect(Locator.text("cy@example.com")).toBeAbsent()
			yield* page.expect(Locator.text(BEA)).toBeAbsent()
			// two called Dee: each is told apart by their address
			yield* page.expect(Locator.text("dee@example.com")).toExist()
			yield* page.expect(Locator.text("dee@elsewhere.example")).toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})
