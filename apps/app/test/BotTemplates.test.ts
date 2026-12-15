import type { BotTemplateWhole } from "@kira/board/Api"
import type { HostedBotCopied } from "@kira/board/Api"
import { Refused } from "@kira/board/Refused"
import { Effect } from "effect"
import { Command } from "effect/ui"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { Html } from "effect/ui/html"
import { TestHost } from "effect/ui/testing"
import type { Board } from "@kira/board/Board"
import { person } from "@kira/board/Values"
import { BEA, StageMessage, world } from "./world.ts"
import { HtmlPlay } from "effect/ui/html/testing"
import { Schema } from "effect"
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
	onSuccess: (_: HostedBotCopied) => "copied",
	onFailure: (_: typeof Failure.Type) => "failed",
})

const TheTemplates = Html.component({
	name: "TheTemplates",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => Templates(h, { key: "templates", props: {} }),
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

	it("copies the bot, its tasks and its watches in one call, on a board that makes all or none", async () => {
		const ADA = "ada@example.com"
		const MAX = `agent_${"d".repeat(32)}`
		let held: Board | undefined
		const { layer } = world(
			(made) => {
				held = made
				made.people.invite(ADA, person(BEA, 1))
				made.people.join(ADA, "Ada", person(ADA, 1))
				made.hosted.make(
					{ id: MAX, name: "Triage", emoji: "🦉", instructions: "Sort." },
					person(ADA, 2),
					null,
				)
				made.hosted.made(MAX, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 3)
				made.hosted.edit(MAX, { offered: true }, person(ADA, 4))
				made.tasks.add(
					{
						id: `task_${"1".repeat(12)}`,
						bot: MAX,
						prompt: "Sort.",
						cron: "0 9 * * 1-5",
						timezone: "UTC",
					},
					person(ADA, 5),
				)
				made.watches.add(
					{ id: `watch_${"1".repeat(12)}`, bot: MAX, prompt: "Look.", phrase: "outage" },
					person(ADA, 5),
				)
			},
			["anthropic/model-1"],
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTemplates, {})
			yield* TestHost.settle
			yield* page.click(copy)
			yield* TestHost.settle
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const mine = held?.hosted.of(BEA) ?? []
		assert.deepStrictEqual(
			mine.map((each) => each.name),
			["Triage"],
		)
		const id = mine[0]?.id ?? ""
		assert.strictEqual(held?.tasks.of(id, BEA).length, 1)
		assert.strictEqual(held?.watches.of(id, BEA).length, 1)
	})
})
