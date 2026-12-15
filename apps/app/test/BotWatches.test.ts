import type { BotWatch } from "@kira/board/BotWatches"
import { Refused } from "@kira/board/Refused"
import { Effect } from "effect"
import { Command } from "effect/ui"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { DialogFrame } from "../src/ui/uicontext/components/Dialog.ts"
import { Watches } from "../src/bots/Watches.ts"
import { AddBotWatch, PauseBotWatch, RemoveBotWatch, SetWatchRunsIn } from "../src/Kira.ts"
import { SCENE_ME } from "./scene.ts"

// What a bot does when someone says something, on its page: set with a phrase and what to do.

const MAX = `agent_${"d".repeat(32)}`
const WATCH = `watch_${"1".repeat(32)}`

const watch: BotWatch = {
	id: WATCH,
	bot: MAX,
	person: "bea@example.com",
	prompt: "Look into it.",
	phrase: "outage",
	paused: false,
	runsIn: "chat",
	lastChat: null,
	runs: 0,
	createdAt: 1,
}

/** What an ask comes back with is left aside: a scene matches it by its arguments. */
const asked = Command.match({ onSuccess: () => "done", onFailure: () => "failed" })

const set = HtmlLocator.role("button", { name: "Set watch" })

describe("a bot's watches on its page", () => {
	// SEEN: "Nothing yet" stood for seconds beside a bot that had some, while they were being read
	it("says it has none only once that has been read", () => {
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(Watches, { bot: MAX, name: "Max" }), (s) => {
					s.loaded("me", SCENE_ME)
						.expectMount(DialogFrame({}))
						.expect(Locator.text("Reading…"))
						.toExist()
						.expect(Locator.text("Nothing yet.", { exact: false }))
						.toBeAbsent()
						.loaded("watches", [])
						.expect(Locator.text("Nothing yet.", { exact: false }))
						.toExist()
						.expect(Locator.text("Reading…"))
						.toBeAbsent()
				}),
			),
		)
	})

	// SEEN: "with 1 task and 2 watches", and the word said nowhere what a watch is
	it("says what a watch is, before and after there are any", () => {
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(Watches, { bot: MAX, name: "Max" }), (s) => {
					const said = Locator.text(
						"A watch starts a chat with Max when someone writes words you choose in a channel Max can read. You hear its answer in your inbox.",
					)
					s.loaded("me", SCENE_ME)
						.expectMount(DialogFrame({}))
						.expect(said)
						.toExist()
						.loaded("watches", [])
						.expect(said)
						.toExist()
				}),
			),
		)
	})

	it("sets one once it has a phrase and what to do, and says why when it can't", () => {
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(Watches, { bot: MAX, name: "Max" }), (s) => {
					s.loaded("me", SCENE_ME)
						.loaded("watches", [])
						.expectMount(DialogFrame({}))
						.expect(set)
						.toBeDisabled()
						.type(HtmlLocator.label("When a message says"), "outage")
						.type(HtmlLocator.label("What to do"), "Look into it.")
						.click(set)
						.expectExact(
							AddBotWatch.make({
								bot: MAX,
								prompt: "Look into it.",
								phrase: "outage",
								runsIn: "conversation",
							}).pipe(asked),
						)
						.fail(AddBotWatch, new Refused({ tag: "BadInput", message: "A bot keeps at most 10." }))
						.expect(Locator.text("A bot keeps at most 10."))
						.toExist()
				}),
			),
		)
	})

	it("lists each with its phrase, and pauses it when asked", () => {
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(Watches, { bot: MAX, name: "Max" }), (s) => {
					s.loaded("me", SCENE_ME)
						.loaded("watches", [watch])
						.expectMount(DialogFrame({}))
						.expect(Locator.text('When a message says "outage"'))
						.toExist()
						.click(HtmlLocator.role("button", { name: "Pause" }))
						.expectExact(PauseBotWatch.make({ id: WATCH, paused: true }).pipe(asked))
						.fail(PauseBotWatch, new Refused({ tag: "Unavailable", message: "Not now." }))
						.expect(Locator.text("Not now."))
						.toExist()
				}),
			),
		)
	})

	it("moves a watch set before into the conversation, and back, one press each", () => {
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(Watches, { bot: MAX, name: "Max" }), (s) => {
					s.loaded("me", SCENE_ME)
						.loaded("watches", [watch])
						.expectMount(DialogFrame({}))
						.expect(Locator.text("in chats of its own", { exact: false }))
						.toExist()
						.click(HtmlLocator.role("button", { name: "Run in your conversation: outage" }))
						.expectExact(SetWatchRunsIn.make({ id: WATCH, runsIn: "conversation" }).pipe(asked))
						.fail(SetWatchRunsIn, new Refused({ tag: "Unavailable", message: "Not now." }))
						.expect(Locator.text("Not now."))
						.toExist()
				}),
			),
		)
	})

	it("asks before removing one, and removes it on a yes", () => {
		const question = HtmlLocator.role("dialog", { name: 'Remove the watch for "outage"?' })
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(Watches, { bot: MAX, name: "Max" }), (s) => {
					s.loaded("me", SCENE_ME)
						.loaded("watches", [watch])
						.expectMount(DialogFrame({}))
						.click(HtmlLocator.role("button", { name: 'Remove the watch for "outage"' }))
						.expect(question)
						.toExist()
						// says what ends, in words about the watch and not about "it"
						.expect(
							Locator.text(
								"It stops for good: a message with those words won't start a chat again. The chats it started stay.",
							),
						)
						.toExist()
						.click(HtmlLocator.role("button", { name: "Remove watch" }))
						.expectExact(RemoveBotWatch.make({ id: WATCH }).pipe(asked))
						.resolve(RemoveBotWatch, undefined)
						.expect(question)
						.toBeAbsent()
				}),
			),
		)
	})
})
