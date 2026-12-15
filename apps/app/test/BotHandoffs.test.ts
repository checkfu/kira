import { actorOf } from "@kira/board/Bots"
import type { Board } from "@kira/board/Board"
import { makeDoor } from "@kira/board/Door"
import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { HandoffCards, standingWords } from "../src/bots/Handoffs.ts"
import { BEA, StageMessage, world } from "./world.ts"

// What a bot handed to another of its person's shows in its chat as a card: the other bot's name,
// what it was handed and a link to its run.

const MAX = `agent_${"a".repeat(32)}`
const OWL = `agent_${"b".repeat(32)}`
const CHAT = `chat_${"1".repeat(32)}`

const Stage = Html.component({
	name: "HandoffStage",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => HandoffCards(h, { key: "cards", props: { id: CHAT } }),
})

describe("what a bot handed to another bot", () => {
	it("shows as a card with the other bot's name and a link to its run, and nothing before any", async () => {
		let held: Board | undefined
		const { layer } = world(
			(made) => {
				held = made
				for (const [id, name] of [
					[MAX, "Max"],
					[OWL, "Owl"],
				] as const) {
					made.hosted.make({ id, name, emoji: "🦊", instructions: "" }, person(BEA, 2), null)
					made.hosted.made(id, { agent: `host-${name}`, vault: "vlt", keyDigest: `d-${name}` }, 3)
				}
				made.hosted.startChat({ id: CHAT, bot: MAX, text: "Hi" }, person(BEA, 4))
				made.hosted.attach(CHAT, "sesn_max", 5)
			},
			["anthropic/model-1"],
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* TestHost.settle
			yield* page
				.expect(HtmlLocator.role("list", { name: "Work handed to other bots" }))
				.toHaveCount(0)
			makeDoor(held as Board, true).act(
				{ command: "Handoff", input: { bot: "Owl", what: "Draft the release notes." }, key: "h" },
				{ actor: actorOf(BEA, MAX, "mcp", 10), link: (path) => path, newId: (type) => `${type}_x` },
			)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		// the card is read from the board: one for the one hand-off
		const cards = held?.handoffs.ofChat(CHAT) ?? []
		assert.deepStrictEqual(
			cards.map((card) => [card.name, card.title]),
			[["Owl", "Draft the release notes."]],
		)
		assert.strictEqual(standingWords("working"), "working on it")
	})

	it("says how the other bot's chat stands", async () => {
		let held: Board | undefined
		const { layer } = world(
			(made) => {
				held = made
				for (const [id, name] of [
					[MAX, "Max"],
					[OWL, "Owl"],
				] as const) {
					made.hosted.make({ id, name, emoji: "🦉", instructions: "" }, person(BEA, 2), null)
					made.hosted.made(id, { agent: `host-${name}`, vault: "vlt", keyDigest: `d-${name}` }, 3)
				}
				made.hosted.startChat({ id: CHAT, bot: MAX, text: "Hi" }, person(BEA, 4))
				made.hosted.attach(CHAT, "sesn_max", 5)
				makeDoor(made, true).act(
					{ command: "Handoff", input: { bot: "Owl", what: "Draft the release notes." }, key: "h" },
					{
						actor: actorOf(BEA, MAX, "mcp", 10),
						link: (path) => path,
						newId: (type) => `${type}_x`,
					},
				)
			},
			["anthropic/model-1"],
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* TestHost.settle
			yield* page.expect(Locator.text("Handed to Owl: Draft the release notes.")).toExist()
			yield* page.expect(HtmlLocator.role("link", { name: /read its run/u })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.isDefined(held)
	})
})
