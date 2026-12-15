import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { describe, it } from "vitest"
import { NewIssueKey } from "../src/NewIssueKey.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { StageMessage, world } from "./world.ts"

// SEEN by a tester: in the New issue dialog, Discard came into the row of chips as the first
// letter was typed, and the chips and Create moved under the pointer. Discard keeps its place
// from the start, unseen and out of reach until there is something to let go.

const Stage = Html.component({
	name: "Stage",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		LocaleProvider(h, {
			props: { locale: "en", labels: KIRA_WORDS },
			view: () =>
				Toaster(h, { children: [NewIssueKey(h, { key: "new", props: { project: null } })] }),
		}),
})

const discard = HtmlLocator.role("button", { name: "Discard" })
// the held place is out of reach, so no reader finds it by its words: it is the inert button
const heldPlace = Locator.tag("button").pipe(Locator.and(Locator.attr("inert", "")))

describe("the New issue dialog's row", () => {
	it("holds Discard's place before anything is written, and offers it after", async () => {
		const { layer } = world()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.press("c")
			yield* TestHost.settle
			// nothing written: the place is there, and nothing to press
			yield* page.expect(heldPlace).toExist()
			yield* page.expect(discard).toBeAbsent()
			yield* page.type(HtmlLocator.label("Issue title"), "F")
			yield* TestHost.settle
			yield* page.expect(discard).toExist()
			yield* page.expect(heldPlace).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
