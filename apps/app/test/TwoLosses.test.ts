import { Effect, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { describe, it } from "vitest"
import { lostWordsToast } from "../src/LostWords.ts"
import { Toaster, ToastProvider } from "../src/ui/uicontext/components/Toast.ts"
import type { showToast } from "../src/ui/uicontext/components/Toast.ts"
import { lostOnBoardToast } from "../src/whiteboard/WhiteboardPage.ts"
import { StageMessage } from "./world.ts"

// Messages with someone's lost words stay until they are closed: one under the id of another would
// take the first one's words with it, and they are nowhere else.

const title = (words: string) =>
	lostWordsToast({ id: "issue:i1:title", what: "the title", words, reason: "It was archived." })

/** A page with a button for each of two losses, under the app's toaster. */
const losing = (toastOf: (words: string) => ReturnType<typeof showToast>) => {
	const Lost = UiSchema.TaggedEnum({ Lost: { words: Schema.String } })
	const Loses = Html.component({ name: "Loses", model: Schema.Struct({}), message: Lost }).make({
		init: () => ({}),
		update: ($, { words }) => $.send(ToastProvider, toastOf(words)),
		view: (h) =>
			h.div.children(
				["First words", "Other words"].map((words) =>
					h.button.key(words).on("click", Lost.Lost({ words })).children(`Lose ${words}`),
				),
			),
	})
	return Html.component({ name: "Page", model: Schema.Struct({}), message: StageMessage }).make({
		init: () => ({}),
		update: ($) => $.model,
		view: (h) => Toaster(h, { children: [Loses(h, { key: "loses" })] }),
	})
}

describe("words lost twice", () => {
	for (const [where, toastOf] of [
		["a whiteboard", lostOnBoardToast],
		["a title", title],
	] as const) {
		it(`stand side by side, and the same ones are said once (${where})`, async () => {
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(losing(toastOf), {})
				const lose = (words: string) =>
					page.click(HtmlLocator.role("button", { name: `Lose ${words}` }))
				yield* lose("First words")
				yield* lose("Other words")
				yield* lose("First words")
				yield* page.expect(Locator.text("“First words”", { exact: false })).toExist()
				yield* page.expect(Locator.text("“Other words”", { exact: false })).toExist()
				yield* page.expect(HtmlLocator.role("button", { name: /^Copy/u })).toHaveCount(2)
			}).pipe(Effect.scoped, Effect.provide(TestHost.layer()), Effect.runPromise)
		})
	}
})
