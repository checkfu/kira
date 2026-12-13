import type { BotTask } from "@kira/board/BotTasks"
import { Effect } from "effect"
import { Command } from "effect/ui"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { Refused } from "@kira/board/Refused"
import { describe, it } from "vitest"
import { Tasks } from "../src/bots/Tasks.ts"
import { RunBotTask } from "../src/Kira.ts"

// What a bot does on its own, on its page: each task can be run now, and shows the times it ran.

const MAX = `agent_${"d".repeat(32)}`
const TASK = `task_${"1".repeat(32)}`

const task = (runs: number): BotTask => ({
	id: TASK,
	bot: MAX,
	person: "bea@example.com",
	prompt: "What is due?",
	cron: "0 9 * * 1-5",
	timezone: "UTC",
	paused: false,
	nextAt: null,
	lastChat: null,
	runs,
	createdAt: 1,
})

/** The ask to run it, with what comes back left aside: a scene matches it by its arguments. */
const asked = Command.match({ onSuccess: () => "ran", onFailure: () => "failed" })

const run = HtmlLocator.role("button", { name: "Run now: What is due?" })
const history = HtmlLocator.role("button", { name: "History" })

describe("a bot's tasks on its page", () => {
	it("runs one now when asked, and offers its history only once it has run", () => {
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(Tasks, { bot: MAX, name: "Max" }), (s) => {
					s.loaded("tasks", [task(0)])
						.expect(history)
						.toBeAbsent()
						.click(run)
						.expectExact(RunBotTask.make({ id: TASK }).pipe(asked))
						// what the server says when it can't is shown
						.fail(RunBotTask, new Refused({ tag: "BadInput", message: "Max is paused." }))
						.expect(Locator.text("Max is paused."))
						.toExist()
				}),
			),
		)
	})

	it("offers the history of one that ran", () => {
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(Tasks, { bot: MAX, name: "Max" }), (s) => {
					s.loaded("tasks", [task(2)])
						.expect(history)
						.toHaveAttribute("aria-expanded", "false")
				}),
			),
		)
	})
})
