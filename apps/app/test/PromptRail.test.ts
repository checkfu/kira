import { Effect, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { assert, describe, it } from "vitest"
import { PromptRail, railOf } from "../src/PromptRail.ts"
import { world } from "./world.ts"

const turn = (
	id: string,
	prompt: string,
	kira?: { readonly kind: "about"; readonly line: string },
) => ({
	id,
	prompt,
	...(kira === undefined ? {} : { kira }),
})
const rowOf = ({ id }: { readonly id: string }) => `turn-${id}`

const StageMessage = UiSchema.TaggedEnum({ Went: { turn: Schema.String } })

/** A conversation of three messages that says which one was gone to. */
const Stage = Html.component({
	name: "Stage",
	model: Schema.Struct({ went: Schema.String }),
	message: StageMessage,
}).make({
	init: () => ({ went: "" }),
	update: ($, { turn: went }) => $.evolve({ went }),
	view: (h, { went }) =>
		h.div.children(
			h.output.children(went),
			PromptRail(h, {
				key: "rail",
				props: { prompts: railOf([turn("1", "One"), turn("2", "Two"), turn("3", "Three")], rowOf) },
				onEmit: (event) => StageMessage.Went(event),
			}),
		),
})

describe("the rail of a conversation's messages", () => {
	it("holds what its person wrote, in order, and nothing kira said for them", () => {
		const turns = [
			turn("1", "Fix the\n\nlogin"),
			turn("2", "", { kind: "about", line: "Its checks failed" }),
			turn("3", "Now the tests"),
			turn("4", "And the docs"),
		]
		assert.deepStrictEqual(railOf(turns, rowOf), [
			{ turn: "1", row: "turn-1", words: "Fix the login" },
			{ turn: "3", row: "turn-3", words: "Now the tests" },
			{ turn: "4", row: "turn-4", words: "And the docs" },
		])
	})

	it("is left out of a conversation short enough to see", () => {
		assert.deepStrictEqual(railOf([turn("1", "Hi"), turn("2", "Bye")], rowOf), [])
	})

	it("goes to the message pressed, by name", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.expect(HtmlLocator.role("navigation", { name: "Your messages" })).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Two" }))
			yield* page.expect(HtmlLocator.role("status")).toHaveText("2")
		}).pipe(Effect.scoped, Effect.provide(world().layer), Effect.runPromise)
	})
})
