import { LEFT_OVER } from "@kira/board/BotBudgets"
import { Effect, Layer, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import {
	CodeWaitingList,
	SendWaitingNow,
	TakeBackWaiting,
	waitingPath,
	WaitingMessages,
} from "../src/WaitingMessages.ts"
import type { WaitingOne } from "../src/WaitingMessages.ts"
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
			yield* page.expect(Locator.text("And then this")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Take back: And then this" }))
		}).pipe(Effect.scoped, Effect.provide([world().layer, layer]), Effect.runPromise)
		assert.deepStrictEqual(taken, ["bot:wait_one"])
		assert.include(kinds, "bot")
		assert.strictEqual(waitingPath("bot"), "/api/bots/chats")
		assert.strictEqual(waitingPath(undefined), "/api/code/sessions")
	})

	it("says why it is held at the bot's limit, and leaves last month's for its person to send", async () => {
		const held = { at: 5, sendingAt: null }
		const note = "Held: Max reached its monthly limit of $5.00."
		const listing = (list: ReadonlyArray<WaitingOne>) =>
			Effect.gen(function* () {
				const page = yield* HtmlPlay.make(Stage, {})
				for (const { note: over, why, state } of list) {
					yield* page.expect(Locator.text(over ?? why ?? "")).toExist()
					const send = HtmlLocator.role("button", { name: "Send: Hello?" })
					yield* state === "Waiting" ? page.expect(send).toBeAbsent() : page.expect(send).toExist()
				}
				yield* page.expect(Locator.text("Waiting for the agent to finish:")).toBeAbsent()
			}).pipe(
				Effect.scoped,
				Effect.provide([
					world().layer,
					CodeWaitingList.toLayer(Effect.succeed(() => Effect.succeed(list))),
				]),
				Effect.runPromise,
			)
		await listing([{ ...held, id: "w1", text: "Hello?", state: "Waiting", note }])
		await listing([{ ...held, id: "w1", text: "Hello?", state: "Offline", why: LEFT_OVER }])
	})

	it("says it waits for a machine that is offline, not for an agent at rest", async () => {
		const Away = Html.component({
			name: "WaitingAwayStage",
			props: Schema.Struct({}),
			model: Schema.Struct({}),
			message: Schema.Never,
		}).make({
			init: () => ({}),
			update: ($) => $.model,
			view: (h) =>
				WaitingMessages(h, {
					key: "waiting",
					props: { id: "code_1", tick: "0", ended: false, away: "studio" },
				}),
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Away, {})
			yield* page.expect(Locator.text("Waiting for studio to be back:")).toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide([
				world().layer,
				CodeWaitingList.toLayer(
					Effect.succeed(() =>
						Effect.succeed([
							{ id: "w1", text: "Later", at: 5, state: "Waiting" as const, sendingAt: null },
						]),
					),
				),
			]),
			Effect.runPromise,
		)
	})
})
