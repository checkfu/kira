import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { IssuePage } from "../src/IssuePage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN (KIR-1260): once an issue was no longer a duplicate, its Activity read "changed the
// duplicate of" and "unmarked it as a duplicate of", naming no issue: the lines named only the
// issue it points at now. Each names the issue it was about, whatever it points at now.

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

describe("an issue's Activity of being a duplicate", () => {
	it("names the other issue on the mark and the unmark, after it is no longer one", async () => {
		const { layer } = world((board) => {
			board.issues.file({ id: "a", title: "Mine" }, person(BEA, 2), "k1")
			board.issues.file({ id: "b", title: "The first one" }, person(BEA, 3), "k2")
			board.issues.file({ id: "c", title: "Its parent" }, person(BEA, 4), "k3")
			board.issues.edit("a", "original", null, "b", person(BEA, 5), "k4")
			board.issues.edit("a", "original", "b", null, person(BEA, 6), "k5")
			board.issues.edit("a", "parent", null, "c", person(BEA, 7), "k6")
			board.issues.edit("a", "parent", "c", null, person(BEA, 8), "k7")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheIssue, {})
			for (const said of [
				"made it a duplicate of",
				"unmarked it as a duplicate of",
				"set the parent to",
				"removed",
			]) {
				yield* page.expect(Locator.text(said, { exact: false })).toExist()
			}
			yield* page
				.expect(Locator.text("unmarked it as a duplicate of KIR-2 The first one", { exact: false }))
				.toExist()
			yield* page
				.expect(Locator.text("made it a duplicate of KIR-2 The first one", { exact: false }))
				.toExist()
			yield* page
				.expect(Locator.text("set the parent to KIR-3 Its parent", { exact: false }))
				.toExist()
			yield* page
				.expect(Locator.text("removed KIR-3 Its parent as the parent", { exact: false }))
				.toExist()
			yield* page.expect(Locator.text("changed the duplicate of", { exact: false })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	}, 20_000)
})
