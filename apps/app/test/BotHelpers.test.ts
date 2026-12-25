import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { HelperCards, helperWords, setWords } from "../src/bots/Helpers.ts"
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

	it("says each way a helper can stand", () => {
		assert.strictEqual(helperWords({ _tag: "Running", standing: "waiting" }), "waiting on a yes")
		assert.strictEqual(helperWords({ _tag: "Failed", why: "no way in" }), "failed: no way in")
		assert.strictEqual(helperWords({ _tag: "Stopped", said: null }), "stopped")
		assert.strictEqual(
			setWords({ id: "s", stopping: false, helpers: [] }),
			"0 helpers, all stopped",
		)
	})
})
