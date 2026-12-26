import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { HelperCards, helperWords } from "../src/bots/Helpers.ts"
import { BEA, StageMessage, world } from "./world.ts"

// The helpers a bot split its work among show in its chat as one card: a row for each, how it
// stands and a link to its chat, and a button that stops them all.

const MAX = `agent_${"a".repeat(32)}`
const CHAT = `chat_${"1".repeat(32)}`

const Stage = Html.component({
	name: "HelperStage",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => HelperCards(h, { key: "cards", props: { id: CHAT } }),
})

const started = () =>
	world(
		(made) => {
			made.hosted.make(
				{ id: MAX, name: "Max", emoji: "🦊", instructions: "" },
				person(BEA, 2),
				null,
			)
			made.hosted.made(MAX, { agent: "host-max", vault: "vlt", keyDigest: "d" }, 3)
			made.hosted.startChat({ id: CHAT, bot: MAX, text: "Hi" }, person(BEA, 4))
			made.hosted.attach(CHAT, "sesn_max", 5)
			made.helpers.start("k", MAX, BEA, [{ what: "Read the docs" }, { what: "Read the code" }], 6)
			const [first] = made.helpers.open()[0]?.helpers ?? []
			made.helpers.ended(first?.chat ?? "", { _tag: "Done", said: "All read" })
		},
		["anthropic/model-1"],
	)

describe("the helpers a bot started", () => {
	it("show a row each with how it stands, and stop at one press", async () => {
		const { board, layer } = started()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.expect(Locator.text("2 helpers, 1 at work")).toExist()
			yield* page.expect(Locator.text("Max: Read the docs")).toExist()
			yield* page.expect(HtmlLocator.role("link", { name: /^done · read its run/u })).toExist()
			yield* page.expect(HtmlLocator.role("link", { name: /^starting · read its run/u })).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Stop all" }))
			yield* page.expect(Locator.text("Stopping the helpers")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.isNotNull(board.helpers.waiting()?.stopAt)
	})

	it("fold to one line once all have ended, which says when one of them failed", async () => {
		for (const [last, said] of [
			[{ _tag: "Done", said: "All read" }, "2 helpers finished"],
			[{ _tag: "Failed", why: "no way in" }, "2 helpers: 1 done, 1 failed"],
		] as const) {
			const { board, layer } = started()
			const second = board.helpers.open()[0]?.helpers.find(({ state }) => state._tag === "Running")
			board.helpers.ended(second?.chat ?? "", last)
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(Stage, {})
				yield* page.expect(Locator.tag("summary")).toHaveText(said)
				yield* page.expect(HtmlLocator.role("button", { name: "Stop all" })).toBeAbsent()
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		}
	})

	it("leave a set that is over once a newer one is started", async () => {
		const { board, layer } = started()
		const end = () => {
			for (const { helpers } of board.helpers.open()) {
				for (const { chat, state } of helpers) {
					if (state._tag === "Running") {
						board.helpers.ended(chat, { _tag: "Done", said: "Done" })
					}
				}
			}
			for (const { id } of board.helpers.open()) {
				board.helpers.told(id, true, 8)
			}
		}
		end()
		const three = [{ what: "North" }, { what: "East" }, { what: "South" }]
		board.helpers.start("k2", MAX, BEA, three, 9)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.expect(Locator.text("3 helpers, 3 at work")).toExist()
			yield* page.expect(Locator.text("2 helpers finished")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says each way a helper can stand", () => {
		assert.strictEqual(helperWords({ _tag: "Running", standing: "waiting" }), "waiting on a yes")
		assert.strictEqual(helperWords({ _tag: "Failed", why: "no way in" }), "failed: no way in")
		assert.strictEqual(helperWords({ _tag: "Stopped", said: null }), "stopped")
	})
})
