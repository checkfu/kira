import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { person } from "@kira/board/Values"
import { describe, it } from "vitest"
import { ConnectedBots } from "../src/ConnectedBots.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// Connected bots on a real board in memory: a bot links to its own memory doc once it has one.

const CLAUDE = `agent_${"c".repeat(32)}`
const CODEX = `agent_${"d".repeat(32)}`

const TheBots = Html.component({
	name: "TheBots",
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
							view: () => ConnectedBots(h, { key: "bots", props: {} }),
						}),
				}),
		}),
})

describe("connected bots", () => {
	it("links to a bot's memory once it has one: the doc it keeps from one session to the next", async () => {
		const { layer } = world((board) => {
			board.bots.connect(CLAUDE, "Claude", person(BEA, 2))
			board.bots.connect(CODEX, "Codex", person(BEA, 3))
			// Claude has asked for its memory; Codex never has
			board.docs.remember(CLAUDE, "Claude", 4)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheBots, {})
			yield* page
				.expect(HtmlLocator.role("link", { name: "Claude's memory" }))
				.toHaveAttribute("href", `/doc/memory_${"c".repeat(32)}`)
			yield* page.expect(HtmlLocator.role("link", { name: "Codex's memory" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
