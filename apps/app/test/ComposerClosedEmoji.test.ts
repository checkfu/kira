import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { Composer } from "../src/ui/uicontext/components/Composer.ts"
import { closedEmoji } from "../src/ui/uicontext/components/Emoji.ts"

// SEEN 2026-12-19 (KIR-1297): ":rocket:" typed whole, its closing colon included, was sent as the
// words ":rocket:"; only a pick from the suggestions made 🚀, while the import made it 🚀 too.

const Stage = Html.component({
	name: "Stage",
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		Composer(h, { key: "box", props: { label: "Message the channel" }, onEmit: () => undefined }),
})

const box = HtmlLocator.role("textbox", { name: "Message the channel" })

describe("a known emoji name closed by its colon", () => {
	it("becomes its emoji as it is typed; an unknown one stays as written", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.type(box, "Scratch emoji :rocket:")
			yield* page.expect(box).toHaveValue("Scratch emoji 🚀")
			yield* page.type(box, "Scratch emoji 🚀 and :not_a_real_one:")
			yield* page.expect(box).toHaveValue("Scratch emoji 🚀 and :not_a_real_one:")
		}).pipe(Effect.scoped, Effect.provide(TestHost.layer()), Effect.runPromise)
	})

	it("is only a name standing on its own, before the caret", () => {
		assert.deepStrictEqual(closedEmoji(":rocket:"), { text: "🚀", caret: 2 })
		assert.deepStrictEqual(closedEmoji("go :tada: now", 9), { text: "go 🎉 now", caret: 5 })
		assert.isNull(closedEmoji("`:rocket:"))
		assert.isNull(closedEmoji("10:30:"))
		assert.isNull(closedEmoji(":rocket: and", 12))
	})
})
