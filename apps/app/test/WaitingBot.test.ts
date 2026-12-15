import { Effect, Layer, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import {
	CodeWaitingList,
	SendWaitingNow,
	TakeBackWaiting,
	waitingPath,
	WaitingMessages,
} from "../src/WaitingMessages.ts"
import { world } from "./world.ts"

// What was written for a bot while it worked: listed above the box and taken back, against the bot
// chat's own routes, as for a coding session against its.

const CHAT = `chat_${"1".repeat(32)}`
const Stage = Html.component({
	name: "WaitingStage",
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		WaitingMessages(h, {
			key: "waiting",
			props: { id: CHAT, tick: "0", ended: false, kind: "bot" },
		}),
})

describe("what waits for a bot", () => {
	it("is read for, and taken back from, the bot's chat, not a coding session", async () => {
		const kinds: Array<string | undefined> = []
		const taken: Array<string> = []
		const layer = Layer.mergeAll(
			CodeWaitingList.toLayer(
				Effect.succeed(({ kind }: { readonly kind?: "code" | "bot" | undefined }) => {
					kinds.push(kind)
					return Effect.succeed([
						{
							id: "wait_one",
							text: "And then this",
							at: 5,
							state: "Waiting" as const,
							sendingAt: null,
						},
					])
				}),
			),
			TakeBackWaiting.toLayer(
				Effect.succeed(
					({
						waiting,
						kind,
					}: {
						readonly waiting: string
						readonly kind?: "bot" | "code" | undefined
					}) => Effect.sync(() => void taken.push(`${kind}:${waiting}`)),
				),
			),
			SendWaitingNow.toLayer(Effect.succeed(() => Effect.void)),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* TestHost.settle
			yield* page.expect(Locator.text("And then this")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Take back: And then this" }))
			yield* TestHost.settle
		}).pipe(Effect.scoped, Effect.provide([world().layer, layer]), Effect.runPromise)
		assert.deepStrictEqual(taken, ["bot:wait_one"])
		assert.include(kinds, "bot")
		assert.strictEqual(waitingPath("bot"), "/api/bots/chats")
		assert.strictEqual(waitingPath(undefined), "/api/code/sessions")
	})
})
