import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { Look } from "../src/bots/Look.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

const MAX = `agent_${"d".repeat(32)}`

/** A bot's page draws its Look under the shell's words and toasts: here, on a stage of its own. */
const TheLook = Html.component({
	name: "TheLook",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		LocaleProvider(h, {
			props: { locale: "en", labels: KIRA_WORDS },
			view: () =>
				ToastProvider(h, {
					props: {},
					view: () =>
						h.main.children(
							Look(h, {
								key: "look",
								props: { bot: { id: MAX, name: "Max", emoji: "orange-blob" } },
							}),
						),
				}),
		}),
})

const button = (name: string) => HtmlLocator.role("button", { name })
const look = HtmlLocator.role("dialog", { name: "Name and face" })
const nameField = HtmlLocator.role("textbox", { name: /Name/u })

// BOTS-15: a bot's name and face change after it is made, by its person
describe("changing a bot's name and face", () => {
	it("renames it and gives it a new face, and the board keeps both", async () => {
		const { board, layer } = world((made) => {
			made.hosted.make(
				{ id: MAX, name: "Max", emoji: "orange-blob", instructions: "" },
				person(BEA, 3),
				null,
			)
			made.hosted.made(MAX, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 4)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheLook, {})
			yield* page.expect(look).toBeAbsent()
			yield* page.click(button("Edit"))
			yield* page.expect(nameField).toHaveValue("Max")
			yield* page.type(nameField, "Maxine")
			yield* page.click(HtmlLocator.role("radio", { name: "Green square" }))
			yield* page.click(HtmlLocator.role("button", { name: "Save" }))
			yield* TestHost.settle
			yield* page.expect(look).toBeAbsent()
			const bot = board.hosted.of(BEA).find((each) => each.id === MAX)
			assert.strictEqual(bot?.name, "Maxine")
			assert.strictEqual(bot?.emoji, "square-green")
			// the host hears of the new name before the bot's next chat
			assert.isTrue(bot?.behind)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("sends nothing when nothing changed", async () => {
		const { board, layer } = world((made) => {
			made.hosted.make(
				{ id: MAX, name: "Max", emoji: "orange-blob", instructions: "" },
				person(BEA, 3),
				null,
			)
			made.hosted.made(MAX, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 4)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheLook, {})
			yield* page.click(button("Edit"))
			yield* page.click(HtmlLocator.role("button", { name: "Save" }))
			yield* TestHost.settle
			yield* page.expect(look).toBeAbsent()
			assert.isFalse(board.hosted.of(BEA).find((each) => each.id === MAX)?.behind)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
