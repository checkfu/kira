import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "vitest"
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
							// in a main of the stage's own, so a test reads the list top to bottom
							view: () => h.main.children(ConnectedBots(h, { key: "bots", props: {} })),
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
			yield* page.expect(HtmlLocator.role("group", { name: /^Claude, connected /u })).toExist()
			yield* page.expect(HtmlLocator.role("group", { name: /^Max/u })).toBeAbsent()
			yield* page.expect(HtmlLocator.role("button", { name: "Disconnect" })).toHaveCount(1)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("opens a bot's notes under it once it has a memory: what it keeps from one session to the next", async () => {
		const legacy = `agent_${"e".repeat(32)}`
		const { layer } = world((board) => {
			board.bots.connect(CLAUDE, "Claude", person(BEA, 2))
			board.bots.connect(CODEX, "Codex", person(BEA, 3))
			// Claude has asked for its memory and kept a note; Codex never has
			board.docs.remember(CLAUDE, "Claude", 4)
			board.botNotes.remember("people/bea.md", "# Bea\nShort PRs.", {
				by: CLAUDE,
				kind: "agent",
				for: BEA,
				door: "mcp",
				at: 5,
			})
			board.bots.connect(legacy, "Cursor", person(BEA, 6))
			board.docs.remember(legacy, "Cursor", 7)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheBots, {})
			yield* page.expect(HtmlLocator.role("button", { name: "Codex's memory" })).toBeAbsent()
			yield* page.expect(HtmlLocator.role("button", { name: "Cursor's memory" })).toExist()
			yield* page
				.expect(Locator.text("Only you and Claude read these notes", { exact: false }))
				.toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Claude's memory" }))
			yield* page
				.expect(Locator.text("Only you and Claude read these notes", { exact: false }))
				.toExist()
			yield* page.expect(Locator.text("people/bea.md")).toExist()
			yield* page.expect(Locator.text("Bea")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it.each(["remembered", "forgotten"])(
		"shows memory before whoami when the app has %s its only note",
		async (state) => {
			const { board, layer } = world((b) => {
				b.bots.connect(CLAUDE, "Claude", person(BEA, 2))
				b.bots.connect(CODEX, "Codex", person(BEA, 3))
				const actor = { by: CLAUDE, kind: "agent", for: BEA, door: "mcp", at: 4 } as const
				b.botNotes.remember("review.md", "Short PRs.", actor)
				if (state === "forgotten") {
					b.botNotes.forget("review.md", { ...actor, at: 5 })
				}
			})
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(TheBots, {})
				const button = (name: string) => HtmlLocator.role("button", { name })
				yield* page.expect(button("Codex's memory")).toBeAbsent()
				yield* page.click(button("Claude's memory"))
				if (state === "forgotten") {
					yield* page.click(button("Changes"))
					yield* page.click(button("Undo the change to review.md"))
				}
				yield* page.expect(button("Read and edit review.md")).toExist()
				assert.strictEqual(board.botNotes.get(CLAUDE, BEA, "review.md")?.text, "Short PRs.")
				assert.isUndefined(board.docs.memory(CLAUDE))
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		},
	)

	// SEEN: one coding app connected four times, four rows alike with nothing to tell them apart
	it("lists an app connected more than once newest first, each by when it connected, the newest marked latest", async () => {
		const older = `agent_${"e".repeat(32)}`
		const { layer } = world((board) => {
			board.bots.connect(older, "Codex", person(BEA, 2))
			board.bots.connect(CLAUDE, "Claude", person(BEA, 3))
			board.bots.connect(CODEX, "Codex", person(BEA, 4))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheBots, {})
			const rows = HtmlLocator.role("group")
			// newest first: the second Codex, Claude, then the first Codex
			yield* page.expect(rows).toHaveCount(3)
			yield* page.expect(Locator.tag("main")).toHaveText(/Codex.*· latest.*Claude.*Codex/su)
			// one row only is the latest: the newest Codex, listed first
			yield* page.expect(Locator.tag("main")).toHaveText(/^(?!.*· latest.*· latest)/su)
			// it says why they are told apart by when, and each can be disconnected from its row
			yield* page.expect(Locator.text("connected more than once", { exact: false })).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Disconnect" })).toHaveCount(3)
			yield* page.expect(HtmlLocator.role("switch", { name: "Pause" })).toHaveCount(3)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says nothing of latest while each app is connected once", async () => {
		const { layer } = world((board) => {
			board.bots.connect(CLAUDE, "Claude", person(BEA, 2))
			board.bots.connect(CODEX, "Codex", person(BEA, 3))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheBots, {})
			yield* page.expect(Locator.text("· latest", { exact: false })).toBeAbsent()
			yield* page.expect(Locator.text("connected more than once", { exact: false })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
