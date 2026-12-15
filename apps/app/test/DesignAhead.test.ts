import { FIRST_PAGE } from "@kira/board/Designs"
import { person } from "@kira/board/Values"
import { Deferred, Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { ahead } from "../src/design/Ahead.ts"
import { DesignPage } from "../src/design/DesignPage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN: Reverse and then Rotate pressed on a gradient before the board had answered the first kept
// only the second: it was worked out from what the layer held before both.

const File = Html.component({
	name: "File",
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
						Toaster(h, { children: [DesignPage(h, { key: "page", props: { id: "f" } })] }),
				}),
		}),
})

const seeded = (designEdits: Effect.Effect<void> | null = null) =>
	world(
		(board) => {
			board.docs.create({ id: "f", kind: "design", title: "Home screen" }, person(BEA, 2), "k1")
			board.designs.edit(
				"f",
				0,
				[
					{
						id: "o1",
						_tag: "AddLayer",
						layer: "card",
						kind: "frame",
						home: { page: FIRST_PAGE },
						place: "i",
						name: "Card",
						styles: { "background-image": "linear-gradient(90deg, #ff0000 0%, #0000ff 100%)" },
					},
				],
				person(BEA, 4),
			)
		},
		[],
		{ environments: [], vaults: [] },
		null,
		[],
		null,
		designEdits,
	)

const button = (name: string) => HtmlLocator.role("button", { name })

describe("an edit of a design the board has not answered yet", () => {
	it("is what the next one is worked out from", async () => {
		const answer = Deferred.makeUnsafe<void>()
		let holding = false
		const { board, layer } = seeded(
			Effect.suspend(() => (holding ? Deferred.await(answer) : Effect.void)),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(button("Card"))
			yield* page.click(button("Edit fill 1"))
			holding = true
			yield* page.click(button("Reverse fill 1"))
			yield* page.click(button("Rotate 90° fill 1"))
			holding = false
			yield* Deferred.succeed(answer, undefined)
			yield* TestHost.settle
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(
			board.designs.canvas("f").layers.get("card")?.styles.get("background-image"),
			"linear-gradient(180deg, #0000ff 0%, #ff0000 100%)",
		)
	})

	it("shows what the engine would take, and leaves the rest as it was", () => {
		const { board } = seeded()
		const held = board.designs.edit("f", 0, [], person(BEA, 5))
		const after = ahead(held, [
			{ _tag: "SetStyle", layer: "card", prop: "opacity", value: "0.5" },
			{ _tag: "SetLayer", layer: "card", slot: "name", value: "Hero" },
			{ _tag: "SetStyle", layer: "card", prop: "behavior", value: "url(x)" },
			{ _tag: "SetStyle", layer: "gone", prop: "opacity", value: "1" },
		])
		const [card] = after.layers
		assert.strictEqual(card?.name, "Hero")
		assert.deepStrictEqual(card?.styles, {
			"background-image": "linear-gradient(90deg, #ff0000 0%, #0000ff 100%)",
			opacity: "0.5",
		})
		assert.strictEqual(after.layers.length, held.layers.length)
		assert.strictEqual(ahead(held, []), held)
	})
})
