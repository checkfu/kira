import type { makeBoard } from "@kira/board/Board"
import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { delegationWords, IssueDelegateState } from "../src/IssueDelegateState.ts"
import { BEA, StageMessage, world } from "./world.ts"

type Board = ReturnType<typeof makeBoard>

// Under an issue's delegate: where the bot's work stands, with a link to its run.

const MAX = `agent_${"d".repeat(32)}`
const Stage = Html.component({
	name: "DelegateStage",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => IssueDelegateState(h, { key: "state", props: { issue: "i1", bot: MAX } }),
})

const setUp = (steps: (made: Board) => void) =>
	world((made) => {
		const bea = person(BEA, 2)
		made.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, bea, null)
		made.hosted.made(MAX, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 3)
		made.issues.file({ id: "i1", title: "Sort the invoices", status: "todo" }, bea, "i1")
		made.issues.edit("i1", "delegate", null, MAX, person(BEA, 10), "d1")
		steps(made)
	})

describe("an issue given to a bot", () => {
	it("says it will start, then that it works, with a link to the run", async () => {
		const { layer } = setUp((made) => {
			const [chat = ""] = made.delegations.wake(11)
			made.hosted.attach(chat, "sess_1", 12)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.expect(Locator.text("Max is working on it")).toExist()
			yield* page
				.expect(HtmlLocator.role("link", { name: "Open the run" }))
				.toHaveAttribute("href", /^\/bots\/chats\/chat_/u)
			// its face works with it
			yield* page
				.expect(Locator.inside(HtmlLocator.role("status"), Locator.attr("data-state", "working")))
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("shows that a refused start has stopped and keeps the link to the run", async () => {
		const { layer } = setUp((made) => {
			const [chat = ""] = made.delegations.wake(11)
			made.hosted.failChat(chat, "Refused", 12)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.expect(Locator.text("Max did not start")).toExist()
			yield* page.expect(HtmlLocator.role("link", { name: "Open the run" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says nothing when no bot works on it in a chat", async () => {
		const { layer } = world((made) => {
			made.issues.file({ id: "i1", title: "Alone", status: "todo" }, person(BEA, 2), "i1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.expect(HtmlLocator.role("status")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("is worded for each state", () => {
		const base = { bot: "Max", chat: null, said: null } as const
		assert.strictEqual(delegationWords({ ...base, state: "paused" }), "Paused: Max will not start")
		assert.strictEqual(delegationWords({ ...base, state: "queued" }), "Max is queued")
		assert.strictEqual(
			delegationWords({ ...base, state: "waiting" }),
			"Waiting for you: Max needs an answer",
		)
		assert.strictEqual(
			delegationWords({ ...base, state: "done", said: "Filed all 12." }),
			"Done: Filed all 12.",
		)
		assert.strictEqual(delegationWords({ ...base, state: "done" }), "Done: Max has answered")
	})
})
