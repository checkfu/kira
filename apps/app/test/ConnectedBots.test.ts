import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { person } from "@kira/board/Values"
import { describe, it } from "vitest"
import { CHOICE_HINTS } from "../src/bots/parts.ts"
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
	// SEEN: a connected app's switches sat beside their names, saying nothing of what each does.
	// Each is a row as Settings has, with a steady line of what it does
	it("says under each switch what it does, the coding one for its own person", async () => {
		const { layer } = world((board) => {
			board.bots.connect(CLAUDE, "Claude", person(BEA, 2))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheBots, {})
			for (const [name, says] of [
				["Pause", CHOICE_HINTS.pausedConnected],
				["Let it change things", CHOICE_HINTS.mayWrite],
				["Trust", CHOICE_HINTS.trusted],
				["Start coding sessions without asking", CHOICE_HINTS.mayStartCode],
			] as const) {
				yield* page.expect(HtmlLocator.role("switch", { name })).toExist()
				yield* page.expect(Locator.text(says)).toExist()
			}
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("lists the apps a person connected, and not a bot they made here", async () => {
		const { layer } = world((board) => {
			board.bots.connect(CLAUDE, "Claude", person(BEA, 2))
			board.hosted.make(
				{ id: CODEX, name: "Max", emoji: "🦊", instructions: "" },
				person(BEA, 3),
				null,
			)
			board.hosted.made(CODEX, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 4)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheBots, {})
			yield* page.expect(HtmlLocator.role("group", { name: "Claude" })).toExist()
			yield* page.expect(HtmlLocator.role("group", { name: "Max" })).toBeAbsent()
			yield* page.expect(HtmlLocator.role("button", { name: "Disconnect" })).toHaveCount(1)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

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
