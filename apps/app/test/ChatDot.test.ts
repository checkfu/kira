import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { ChatDot } from "../src/ChatDot.ts"
import { BEA, StageMessage, world } from "./world.ts"

// KIR-666. The rail's Chat button wears a dot while a channel or a conversation holds something
// new to its reader: not one they wrote, not one in a channel they muted.

const ADA = "ada@example.com"
const MAX = `agent_${"d".repeat(32)}`

const seeded = (say: boolean, muted = false) =>
	world((board) => {
		const bea = person(BEA, 2)
		board.people.invite(ADA, bea)
		board.people.join(ADA, "Ada", person(ADA, 2))
		board.channels.create({ id: "c1", title: "general" }, bea, "c1")
		if (muted) {
			board.channels.mute("c1", true, bea)
		}
		if (say) {
			board.messages.post(
				{ id: "m1", homeType: "channel", home: "c1", body: "Hello" },
				person(ADA, 1001),
				"said-m1",
			)
		}
	})

const stage = Html.component({
	name: "Stage",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => h.div.children(ChatDot(h, { key: "chat-dot" })),
})

const dot = Locator.attr("data-dot", "chat")

describe("the rail's Chat dot", () => {
	it("is there while a channel holds something new to its reader", async () => {
		const { layer } = seeded(true)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage, {})
			yield* page.expect(dot).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("is there where only the reader's own bot, woken by somebody else, calls them", async () => {
		const { layer } = world((board) => {
			const bea = person(BEA, 2)
			board.channels.create({ id: "c1", title: "general" }, bea, "c1")
			board.bots.connect(MAX, "Max", bea)
			board.messages.post(
				{ id: "m1", homeType: "channel", home: "c1", body: `@${BEA} can have me do it.` },
				{ ...board.bots.admit(BEA, MAX, "mcp", 1001), bare: true },
				"said-m1",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage, {})
			yield* page.expect(dot).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("is not there when nothing is new, nor when only a muted channel has", async () => {
		for (const [say, muted] of [
			[false, false],
			[true, true],
		] as const) {
			const { layer } = seeded(say, muted)
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(stage, {})
				yield* page.expect(dot).toBeAbsent()
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		}
	})
})
