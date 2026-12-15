import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { BotHome } from "../src/bots/Bot.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN: Change on a bot's instructions opened the box with the caret nowhere: the words to change
// were one more click away. Each Change that opens a field on a bot's page puts the caret in it.

const MAX = `agent_${"d".repeat(32)}`

const TheBot = Html.component({
	name: "TheBot",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		LocaleProvider(h, {
			props: { locale: "en", labels: KIRA_WORDS },
			view: () =>
				NowProvider(h, {
					key: "now",
					view: () =>
						ToastProvider(h, {
							props: {},
							view: () => BotHome(h, { key: "page", props: { id: MAX } }),
						}),
				}),
		}),
})

/** Max, told what to do, with a task of its own. */
const max = () =>
	world((made) => {
		made.hosted.make(
			{ id: MAX, name: "Max", emoji: "🦊", instructions: "Keep the board tidy." },
			person(BEA, 3),
			null,
		)
		made.hosted.made(MAX, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 4)
		made.tasks.add(
			{
				id: `task_${"1".repeat(32)}`,
				bot: MAX,
				prompt: "What is due?",
				cron: "0 9 * * *",
				timezone: "UTC",
			},
			person(BEA, 5),
		)
	})

describe("a Change on a bot's page", () => {
	it("opens its instructions with the caret in them, each time", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheBot, {})
			const change = Locator.inside(
				HtmlLocator.role("region", { name: "Instructions" }),
				HtmlLocator.role("button", { name: "Change" }),
			)
			const instructions = HtmlLocator.role("textbox", { name: "Instructions" })
			yield* page.click(change)
			yield* page.expect(instructions).toBeFocused()
			yield* page.click(HtmlLocator.role("button", { name: "Cancel" }))
			yield* page.click(change)
			yield* page.expect(instructions).toBeFocused()
		}).pipe(Effect.scoped, Effect.provide(max().layer), Effect.runPromise)
	})

	it("opens a task with the caret in what to do", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheBot, {})
			yield* page.click(HtmlLocator.role("button", { name: /^More about/u }))
			yield* page.click(HtmlLocator.role("button", { name: "Change the task: What is due?" }))
			yield* page
				.expect(
					Locator.inside(
						HtmlLocator.role("form", { name: "Change the task" }),
						HtmlLocator.role("textbox", { name: "What to do" }),
					),
				)
				.toBeFocused()
		}).pipe(Effect.scoped, Effect.provide(max().layer), Effect.runPromise)
	})
})
