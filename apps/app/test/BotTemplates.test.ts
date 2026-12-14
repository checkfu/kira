import type { BotTemplateWhole } from "@kira/board/Api"
import type { HostedBot } from "@kira/board/HostedBots"
import { Refused } from "@kira/board/Refused"
import { Effect } from "effect"
import { Command } from "effect/ui"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { Templates } from "../src/bots/Templates.ts"
import { CopyBotTemplate } from "../src/Kira.ts"
import type { Failure } from "../src/kira/Client.ts"

// Bots teammates offer as templates, on the page of your own bots: each can be copied.

const template: BotTemplateWhole = {
	id: `agent_${"d".repeat(32)}`,
	name: "Triage",
	emoji: "🦉",
	instructions: "Sort new issues each morning.\nAsk before closing any.",
	model: null,
	by: "ada@example.com",
	byName: "Ada",
	tasks: [{ prompt: "Sort what came in.", cron: "0 9 * * 1-5", timezone: "UTC" }],
	watches: [{ prompt: "Look into it.", phrase: "outage" }],
}

/** What a copy comes back with is left aside: a scene matches it by its arguments. */
const asked = Command.match({
	onSuccess: (_: HostedBot) => "copied",
	onFailure: (_: typeof Failure.Type) => "failed",
})

const copy = HtmlLocator.role("button", { name: "Make a copy of Triage" })

describe("bots teammates offer as templates", () => {
	it("shows nothing while there are none", () => {
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(Templates, {}), (s) => {
					s.loaded("templates", []).expect(Locator.text("From teammates")).toBeAbsent()
				}),
			),
		)
	})

	it("says whose each is and what a copy comes with, and copies it when asked", () => {
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(Templates, {}), (s) => {
					s.loaded("templates", [template])
						// one row: its name, then quiet after it whose it is, what a copy comes with, what it does
						.expect(
							Locator.text("By Ada · with 1 task and 1 watch · Sort new issues each morning."),
						)
						.toExist()
						.click(copy)
						.expectExact(CopyBotTemplate.make({ template }).pipe(asked))
						// what the server says when it can't is shown
						.fail(CopyBotTemplate, new Refused({ tag: "Unavailable", message: "No host." }))
						.expect(Locator.text("No host."))
						.toExist()
				}),
			),
		)
	})
})
