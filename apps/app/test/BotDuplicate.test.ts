import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { assert, it } from "vitest"
import { Duplicate } from "../src/bots/Duplicate.ts"
import { BEA, StageMessage, world } from "./world.ts"

const MAX = `agent_${"d".repeat(32)}`

const Stage = Html.component({
	name: "DuplicateStage",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => Duplicate(h, { key: "duplicate", props: { bot: MAX } }),
})

it("makes one more bot of one's own, told the same", async () => {
	const { layer, board } = world(
		(b) => {
			b.hosted.make(
				{ id: MAX, name: "Max", emoji: "🦊", instructions: "Keep the week tidy." },
				person(BEA, 3),
				null,
			)
		},
		["anthropic/model-1"],
	)
	await Effect.gen(function* () {
		const page = yield* HtmlPlay.make(Stage, {})
		yield* page.click(HtmlLocator.role("button", { name: "Duplicate" }))
		assert.sameDeepMembers(
			board.hosted.of(BEA).map(({ name, instructions }) => [name, instructions]),
			[
				["Max", "Keep the week tidy."],
				["Max copy", "Keep the week tidy."],
			],
		)
		yield* page.expect(HtmlLocator.role("alert")).toBeAbsent()
	}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
})
