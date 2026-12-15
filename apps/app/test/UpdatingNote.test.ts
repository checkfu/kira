import { Effect, Layer, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { TestClock } from "effect/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { describe, it } from "vitest"
import { UpdatingNote, UPDATING_WORDS } from "../src/UpdatingNote.ts"
import { Waiting } from "../src/kira/Waiting.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { StageMessage } from "./world.ts"

// After a deploy a change the client asks again for goes through once the update is done, and for
// up to half a minute the page said nothing. It says so while a call is waited out, until the wait
// is over, and says nothing for calls answered the first time.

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
			view: () => Toaster(h, { children: UpdatingNote(h, { key: "note" }) }),
		}),
})

const said = Locator.text(UPDATING_WORDS.title)

describe("the note that the server is being updated", () => {
	it("is said while a change waits out the update, and gone when the wait is over", async () => {
		await Effect.gen(function* () {
			const waiting = yield* Effect.service(Waiting)
			const page = yield* HtmlPlay.make(Stage, {})
			yield* TestHost.settle
			yield* page.expect(said).toBeAbsent()
			waiting.began()
			yield* TestHost.settle
			yield* page.expect(said).toExist()
			// a second call waited out is the same note, and it stays until both have answered
			waiting.began()
			yield* TestHost.settle
			yield* page.expect(said).toExist()
			waiting.ended()
			yield* TestClock.adjust("10 seconds")
			yield* TestHost.settle
			yield* page.expect(said).toExist()
			waiting.ended()
			yield* TestHost.settle
			// closed: the toast is on its way out (its exit has no animation to end here)
			yield* page.expect(HtmlLocator.role("dialog")).toHaveAttribute("data-ending-style", "")
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(TestHost.layer(), TestClock.layer())),
			Effect.runPromise,
		)
	})

	it("says nothing while no call is being waited out", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* TestHost.settle
			yield* TestClock.adjust("30 seconds")
			yield* TestHost.settle
			yield* page.expect(said).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(TestHost.layer(), TestClock.layer())),
			Effect.runPromise,
		)
	})
})
