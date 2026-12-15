import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { TestClock } from "effect/testing"
import { TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { DocPage } from "../src/DocPage.ts"
import { makeTypedAhead, TypedAhead } from "../src/doc/TypedAhead.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN (KIR): New doc, then typing at once with no pause: "C" ran as the New issue key and "hec"
// vanished, the doc stayed empty. The press now takes the focus into a field of its own and the
// doc's page, once it opens, takes what was typed there as the start of its title.

/** A field that has been typed in, as the press's own would have been. */
const catcherWith = (typed: string) => {
	const state = { removed: 0 }
	return { state, catcher: { value: () => typed, remove: () => (state.removed += 1) } }
}

describe("what is typed while a new doc is on its way", () => {
	it("is handed to that doc's page once, and the field goes", () => {
		const { state, catcher } = catcherWith("Check typed")
		const ahead = makeTypedAhead(
			() => catcher,
			8000,
			() => undefined,
		)
		ahead.hold(ahead.begin(), "doc_a")
		assert.strictEqual(ahead.take("doc_b"), "", "another doc's page takes nothing")
		assert.strictEqual(ahead.take("doc_a"), "Check typed")
		assert.strictEqual(state.removed, 1)
		assert.strictEqual(ahead.take("doc_a"), "", "taken once")
	})

	it("goes with the field when the doc was never made, or its page never opened", () => {
		const failed = catcherWith("lost")
		const ahead = makeTypedAhead(
			() => failed.catcher,
			8000,
			() => undefined,
		)
		ahead.drop(ahead.begin())
		assert.strictEqual(failed.state.removed, 1)
		// held, and the wait runs out before any page asks
		const waited = catcherWith("late")
		const waits: Array<() => void> = []
		const slow = makeTypedAhead(
			() => waited.catcher,
			8000,
			(run) => {
				waits.push(run)
			},
		)
		slow.hold(slow.begin(), "doc_c")
		waits.forEach((run) => run())
		assert.strictEqual(waited.state.removed, 1)
		assert.strictEqual(slow.take("doc_c"), "")
	})
})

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

describe("a new doc's page", () => {
	it("starts its title with what was typed before it was there, with the caret in it, and keeps it", async () => {
		const { board, layer } = world((made) => {
			made.docs.create({ id: "doc_a", title: "Untitled", text: "" }, person(BEA, 2), "k1")
		})
		await Effect.gen(function* () {
			const ahead = yield* Effect.service(TypedAhead)
			ahead.hold({ value: () => "Check typed at once", remove: () => undefined }, "doc_a")
			const page = yield* HtmlPlay.make(Stage, {})
			yield* TestHost.settle
			const title = HtmlLocator.label("Title")
			yield* page.expect(title).toHaveValue("Check typed at once")
			yield* page.expect(title).toBeFocused()
			yield* TestClock.adjust("3 seconds")
			yield* TestHost.settle
			assert.strictEqual(board.docs.get("doc_a")?.title, "Check typed at once")
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})
})
