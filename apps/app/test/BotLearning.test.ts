import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, it } from "vitest"
import { Learning } from "../src/bots/Learning.ts"
import { LiveIssues } from "../src/LiveIssues.ts"
import { BEA, StageMessage, world } from "./world.ts"

const bot = `agent_${"d".repeat(32)}`
const Page = Html.component({
	name: "TheLearning",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		h.div.children(
			LiveIssues(h, { key: "live" }),
			Learning(h, { key: "learning", props: { bot, name: "Max" } }),
		),
})

it("turns on and off whether a bot keeps what it learns, and says what that cost", async () => {
	const { board, layer } = world((made) => {
		made.hosted.make({ id: bot, name: "Max", emoji: "🦊", instructions: "" }, person(BEA, 3), null)
		made.hosted.made(bot, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 4)
		made.hosted.startChat({ id: "chat_00000001", bot, text: "Hi" }, person(BEA, 5))
		made.costs.keepSide("chat_00000001", "notes", { micros: 20_000, unpriced: 0, at: Date.now() })
	})
	const isOn = () => board.botLearning.get(bot, person(BEA, 9)).on
	await Effect.gen(function* () {
		const page = yield* HtmlPlay.make(Page, {})
		const toggle = HtmlLocator.role("switch", { name: "Keep what it learns" })
		assert.isFalse(isOn())
		yield* page.expect(Locator.text("Keeping what it learned cost $0.02 this month.")).toExist()
		yield* page.click(toggle)
		assert.isTrue(isOn())
		yield* page.click(toggle)
		assert.isFalse(isOn())
	}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
})
