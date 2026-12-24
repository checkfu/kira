import type { Board } from "@kira/board/Board"
import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { assert, describe, it } from "vitest"
import { BotReactions } from "../src/bots/Reactions.ts"
import { BEA, StageMessage, world } from "./world.ts"

// The emoji a person puts on an answer of their bot's.

const MAX = `agent_${"d".repeat(32)}`
const CHAT = `chat_${"1".repeat(32)}`

const Stage = Html.component({
	name: "ReactionsStage",
	props: Schema.Struct({ can: Schema.Boolean }),
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		BotReactions(h, {
			key: "marks",
			props: { chat: CHAT, turn: "turn_1", answer: "It is on Tuesday.", can: h.props.can },
		}),
})

const seed = (board: Board) => {
	board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, person(BEA, 3), null)
	board.hosted.made(MAX, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 4)
	board.hosted.startChat({ id: CHAT, bot: MAX, text: "When?" }, person(BEA, 5))
}

const button = (name: string | RegExp) => HtmlLocator.role("button", { name })
const chip = button(/^👍 1:/u)

describe("an emoji on a bot's answer", () => {
	it("is added, shown after a reload, and taken off", async () => {
		const { layer, board } = world(seed)
		const marks = () => board.botReactions.of(CHAT, person(BEA, 9))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, { can: true })
			yield* page.expect(chip).toBeAbsent()
			yield* page.click(button("Add a reaction"))
			yield* page.click(button("+1"))
			yield* page.expect(chip).toExist()
			assert.deepStrictEqual(marks(), [{ turn: "turn_1", emoji: "👍" }])
			assert.deepStrictEqual(
				board.botReactions.toTell(CHAT).map(({ said }) => said),
				["It is on Tuesday."],
			)

			const again = yield* HtmlPlay.make(Stage, { can: true })
			yield* again.expect(chip).toExist()
			yield* again.click(chip)
			yield* again.expect(chip).toBeAbsent()
			assert.isEmpty(marks())
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("shows and can't be changed where the conversation is only read", async () => {
		const { layer } = world((board) => {
			seed(board)
			board.botReactions.set(
				{ chat: CHAT, turn: "turn_1", emoji: "👍", on: true, said: "It is" },
				person(BEA, 6),
			)
			board.disconnectBot(MAX, person(BEA, 7))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, { can: false })
			yield* page.expect(chip).toBeDisabled()
			yield* page.expect(button("Add a reaction")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
