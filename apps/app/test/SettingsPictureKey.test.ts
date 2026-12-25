import type { Board } from "@kira/board/Board"
import { Effect, Layer, Redacted, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { PictureKeyOf, RemovePictureKey, SetPictureKey } from "../src/PictureKey.ts"
import { PictureKey } from "../src/settings/PictureKey.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { beaIsMember, StageMessage, world } from "./world.ts"

// The key that pays for bots' pictures, as an admin gives it and a member reads of it.

const KEY = "sk-4d7a1c-never-shown"

const Stage = Html.component({
	name: "PictureKeyStage",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		LocaleProvider(h, {
			props: { locale: "en", labels: KIRA_WORDS },
			view: () => PictureKey(h, { key: "picture-key" }),
		}),
})

const serving = (
	key: { readonly by: string; readonly at: number } | null,
	sent: Array<string>,
	seed: (board: Board) => void = () => undefined,
) =>
	Layer.mergeAll(
		world(seed).layer,
		PictureKeyOf.toLayer(Effect.succeed(() => Effect.succeed({ canKeep: true, key }))),
		SetPictureKey.toLayer(
			Effect.succeed(({ value }: { readonly value: Redacted.Redacted }) =>
				Effect.sync(() => {
					sent.push(Redacted.value(value))
				}),
			),
		),
		RemovePictureKey.toLayer(
			Effect.succeed(() =>
				Effect.sync(() => {
					sent.push("removed")
				}),
			),
		),
	)

const field = HtmlLocator.label("OpenAI key")

describe("settings: the key for pictures", () => {
	it("sends what an admin types once, and the page keeps none of it", async () => {
		const sent: Array<string> = []
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.expect(Locator.text("No key, so no bot makes pictures")).toExist()
			yield* page.fill(field, KEY)
			yield* page.click(HtmlLocator.role("button", { name: "Save key" }))
			yield* page.expect(field).toHaveValue("")
			assert.deepStrictEqual(sent, [KEY])
		}).pipe(Effect.scoped, Effect.provide(serving(null, sent)), Effect.runPromise)
	})

	it("tells a member who gave it, with nothing that would refuse them", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.expect(Locator.text("Set by Ada")).toExist()
			yield* page.expect(HtmlLocator.role("button")).toBeAbsent()
			yield* page.expect(field).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide(serving({ by: "Ada", at: 1 }, [], beaIsMember)),
			Effect.runPromise,
		)
	})
})
