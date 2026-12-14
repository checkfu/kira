import { Effect, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { Composer } from "../src/ui/uicontext/components/Composer.ts"
import { endedWhy, saidAfter, withSaid } from "../src/ui/uicontext/components/Dictation.ts"
import { only } from "../src/ui/uicontext/components/Emit.ts"
import { world } from "./world.ts"

// Dictation in the composer: a mic that writes what is said into the field. The browser does the
// hearing; here a stand-in for its speech recognition says what the test tells it to.

/** The browser's speech recognition, as far as dictation uses it, said to by the test. */
class Hearing {
	static now: Hearing | null = null
	onresult: ((event: unknown) => void) | null = null
	onerror: ((event: { readonly error: string }) => void) | null = null
	onend: (() => void) | null = null
	start() {
		Hearing.now = this
	}
	abort() {
		Hearing.now = null
	}
	/** One result, settled or still being heard. */
	say(text: string, isFinal: boolean) {
		this.onresult?.({
			resultIndex: 0,
			results: [Object.assign([{ transcript: text }], { isFinal })],
		})
	}
}

/** Runs with a browser that can hear, or one that cannot. */
const withBrowser = async (hears: boolean, body: () => Promise<void>) => {
	const scope: { SpeechRecognition?: unknown } = globalThis
	if (hears) {
		scope.SpeechRecognition = Hearing
	}
	try {
		await body()
	} finally {
		delete scope.SpeechRecognition
		Hearing.now = null
	}
}

const StageMessage = UiSchema.TaggedEnum({ Sent: { text: Schema.String } })

/** A composer, and the last thing it sent beside it. */
const stage = (dictation: boolean) =>
	Html.component({
		name: "TheComposer",
		model: Schema.Struct({ sent: Schema.String }),
		message: StageMessage,
	}).make({
		init: () => ({ sent: "" }),
		update: ($, message) =>
			StageMessage.match(message, { Sent: ({ text }) => $.evolve({ sent: text }) }),
		view: (h, model) =>
			h.div.children(
				h.output.attrs({ "aria-label": "Sent" }).children(model.sent),
				Composer(h, {
					key: "composer",
					props: { label: "Message Max", dictation, hints: false },
					onEmit: only({ Sent: ({ text }) => StageMessage.Sent({ text }) }),
				}),
			),
	})

const mic = HtmlLocator.role("button", { name: "Dictate" })
const stop = HtmlLocator.role("button", { name: "Stop dictating" })
const field = Locator.tag("textarea").pipe(Locator.and(Locator.attr("aria-label", "Message Max")))

describe("dictation in the composer", () => {
	it("has no mic where the browser can't hear, or where it wasn't asked for", async () => {
		const { layer } = world()
		await withBrowser(false, () =>
			Effect.gen(function* () {
				const page = yield* HtmlPlay.make(stage(true), {})
				yield* page.expect(mic).toBeAbsent()
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise),
		)
		await withBrowser(true, () =>
			Effect.gen(function* () {
				const page = yield* HtmlPlay.make(stage(false), {})
				yield* page.expect(mic).toBeAbsent()
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise),
		)
	})

	it("writes what is said after what was written, settles it, and lets go of the mic when sent", async () => {
		const { layer } = world()
		await withBrowser(true, () =>
			Effect.gen(function* () {
				const page = yield* HtmlPlay.make(stage(true), {})
				yield* page.type(field, "Plan the")
				yield* page.click(mic)
				yield* TestHost.settle
				yield* page.expect(stop).toHaveAttribute("aria-pressed", "true")
				yield* page.expect(Locator.text("Listening…")).toExist()
				// words still being heard stand, and the next replace them
				Hearing.now?.say("weak", false)
				yield* TestHost.settle
				yield* page.expect(field).toHaveValue("Plan the weak")
				Hearing.now?.say("week ahead", true)
				yield* TestHost.settle
				yield* page.expect(field).toHaveValue("Plan the week ahead")
				Hearing.now?.say("please", true)
				yield* TestHost.settle
				yield* page.expect(field).toHaveValue("Plan the week ahead please")
				yield* page.click(HtmlLocator.role("button", { name: "Send" }))
				yield* TestHost.settle
				yield* page.expect(HtmlLocator.label("Sent")).toHaveText("Plan the week ahead please")
				yield* page.expect(mic).toHaveAttribute("aria-pressed", "false")
				// the microphone was let go of
				assert.strictEqual(Hearing.now, null)
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise),
		)
	})

	it("stops when the mic is pressed again, and says why when the browser would not hear", async () => {
		const { layer } = world()
		await withBrowser(true, () =>
			Effect.gen(function* () {
				const page = yield* HtmlPlay.make(stage(true), {})
				yield* page.click(mic)
				yield* TestHost.settle
				yield* page.click(stop)
				yield* TestHost.settle
				yield* page.expect(mic).toHaveAttribute("aria-pressed", "false")
				assert.strictEqual(Hearing.now, null)
				yield* page.click(mic)
				yield* TestHost.settle
				Hearing.now?.onerror?.({ error: "not-allowed" })
				yield* TestHost.settle
				yield* page
					.expect(HtmlLocator.role("alert"))
					.toHaveText(
						"The browser didn't let Kira use the microphone. Allow it for this page, then try again.",
					)
				yield* page.expect(mic).toHaveAttribute("aria-pressed", "false")
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise),
		)
	})
})

describe("what was said, set into the words already there", () => {
	it("puts one space between, none doubled, and nothing for silence", () => {
		assert.strictEqual(saidAfter("Plan the", " week "), "Plan the week")
		assert.strictEqual(saidAfter("Plan the ", "week"), "Plan the week")
		assert.strictEqual(saidAfter("", "week"), "week")
		assert.strictEqual(saidAfter("Plan", "  "), "Plan")
	})

	it("keeps what came after the caret after it", () => {
		assert.strictEqual(withSaid("Plan", "the week", "ahead"), "Plan the week ahead")
		assert.strictEqual(withSaid("", "", "ahead"), "ahead")
	})

	it("says nothing of an end by silence, and plainly of one it doesn't know", () => {
		assert.strictEqual(endedWhy("no-speech"), null)
		assert.strictEqual(endedWhy("something-new"), "Dictation stopped. Try again.")
	})
})
