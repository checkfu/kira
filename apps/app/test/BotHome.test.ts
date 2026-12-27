import type { BotChat } from "@kira/board/HostedBots"
import { person } from "@kira/board/Values"
import { Effect, Layer, Option, Redacted, Schema } from "effect"
import { HttpClient, HttpClientResponse } from "effect/http"
import { Html, HtmlCommand } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay, HtmlScene } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { Command, Component, Router } from "effect/ui"
import { makeBoard } from "@kira/board/Board"
import { makeBotBudgetClock } from "../../server/src/BotBudgetClock.ts"
import { makeCheckfu } from "../../server/src/Checkfu.ts"
import { Board, Host } from "../../server/src/Services.ts"
import { HostHookOf } from "../src/settings/HostHook.ts"
import { Refused } from "@kira/board/Refused"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { EditHostedBot, StartBotChat } from "../src/Kira.ts"
import { Composer, FocusDraft } from "../src/ui/uicontext/components/Composer.ts"
import { KeepDraft } from "../src/ui/uicontext/components/KeptDraft.ts"
import { DialogFrame } from "../src/ui/uicontext/components/Dialog.ts"
import { assert, describe, it } from "vitest"
import { BotHome, chatState, usedWords } from "../src/bots/Bot.ts"
import { BotSettings } from "../src/bots/BotSettings.ts"
import { CHATS_SPEAKING } from "../src/bots/Doing.ts"
import { CHOICE_HINTS, HOST_UNREACHABLE_BOTS } from "../src/bots/parts.ts"
import { HoldForNewChat } from "../src/bots/Chat.ts"
import { RetireBot } from "../src/bots/Retired.ts"
import { LookingProvider } from "../src/Looking.ts"
import { NowProvider } from "../src/Now.ts"
import { AppRoute } from "../src/routes.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, UNREACHED, world } from "./world.ts"

const MAX = `agent_${"d".repeat(32)}`
const CHAT = `chat_${"1".repeat(32)}`
const OTHER = `chat_${"2".repeat(32)}`

const TheBot = Html.component({
	name: "TheBot",
	props: Schema.Struct({ write: Schema.optional(Schema.Boolean) }),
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
							view: () =>
								LookingProvider(h, {
									key: "looking",
									view: () => BotHome(h, { key: "page", props: { id: MAX, write: h.props.write } }),
								}),
						}),
				}),
		}),
})

/** How the bot is set up: its Settings tab. */
const ItsSettings = Html.component({
	name: "ItsSettings",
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
							view: () =>
								LookingProvider(h, {
									key: "looking",
									view: () => BotSettings(h, { key: "page", props: { id: MAX } }),
								}),
						}),
				}),
		}),
})

/** What waits in the settings, as the bot's page says it. */
const toSee = HtmlLocator.role("region", { name: "What to see to" })

// what a bot with nothing begun could do on its own is folded under one line
const more = Locator.text("More about Max", { exact: false })

describe("one of your bots", () => {
	it("is asked for a skill with a slash in the first words to it", async () => {
		const { layer, board } = world(
			(made) => {
				made.hosted.make(
					{ id: MAX, name: "Max", emoji: "🦊", instructions: "" },
					person(BEA, 3),
					null,
				)
				made.hosted.made(MAX, { agent: "host", vault: "vlt", keyDigest: "d" }, 4)
				made.skills.make(
					{ id: "s1", name: "weekly-report", when: "When asked for the week", text: "Read it." },
					person(BEA, 5),
					"k1",
				)
			},
			["anthropic/model-1"],
		)
		board.skills.give(MAX, [], ["s1"], person(BEA, 6), "k2")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheBot, {})
			yield* TestHost.settle
			const box = HtmlLocator.role("combobox", { name: "Message Max" })
			yield* page.type(box, "/week")
			yield* page.click(HtmlLocator.role("option", { name: /weekly-report/u }))
			yield* page.expect(box).toHaveValue("Use the skill weekly-report: ")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("opens on its conversation once there is one, with the earlier chats under Earlier conversations", async () => {
		const MAIN = `chat_${"2".repeat(32)}`
		const { layer } = world((made) => {
			made.hosted.make(
				{ id: MAX, name: "Max", emoji: "🦊", instructions: "" },
				person(BEA, 3),
				null,
			)
			made.hosted.made(MAX, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 4)
			made.hosted.startChat({ id: CHAT, bot: MAX, text: "What is stuck?" }, person(BEA, 5))
			made.hosted.startChat({ id: MAIN, bot: MAX, text: "Hello", main: true }, person(BEA, 6))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheBot, {})
			// the conversation is one press away, and its composer is not here: it is the chat's
			yield* page
				.expect(HtmlLocator.role("link", { name: "Open your conversation" }))
				.toHaveAttribute("href", `/bots/chats/${MAIN}`)
			yield* page.expect(HtmlLocator.role("textbox", { name: "Message Max" })).toHaveCount(0)
			// the chat from before is an earlier conversation, and the conversation is not among them
			const earlier = HtmlLocator.role("region", { name: "Earlier conversations" })
			yield* page
				.expect(Locator.inside(earlier, HtmlLocator.role("link", { name: /What is stuck\?/u })))
				.toExist()
			yield* page
				.expect(Locator.inside(earlier, HtmlLocator.role("link", { name: /Hello/u })))
				.toHaveCount(0)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says as sharing stops what asks its person again, and where to read what others wrote", async () => {
		const STUDIO = `machine_${"1".repeat(32)}`
		const bea = person(BEA, 3)
		const { layer, board } = world((made) => {
			made.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, bea, null)
			made.hosted.made(MAX, { agent: "host", vault: "vlt", keyDigest: "d" }, 4)
			made.projects.create({ id: "p_app", title: "App" }, bea, "p1")
			made.machines.connect({ id: STUDIO, name: "Studio" }, bea)
			made.hosted.edit(
				MAX,
				{ machineFolder: { machine: STUDIO, project: "p_app", writes: "always" } },
				person(BEA, 5),
			)
			made.hosted.edit(MAX, { shared: true }, person(BEA, 6))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ItsSettings, {})
			const sharing = HtmlLocator.role("region", { name: "Sharing" })
			const asksAgain = Locator.inside(
				sharing,
				Locator.text("asks you before each file it changes", { exact: false }),
			)
			yield* page.expect(asksAgain).toBeAbsent()
			yield* page.click(HtmlLocator.role("radio", { name: "Only me" }))
			yield* page.click(Locator.inside(sharing, HtmlLocator.role("button", { name: "Save" })))
			yield* page.expect(asksAgain).toExist()
			yield* page
				.expect(HtmlLocator.role("link", { name: "see its earlier versions" }))
				.toHaveAttribute("href", `/bots/yours/${MAX}#bot-told`)
			const now = board.hosted.get(MAX)
			assert.deepStrictEqual(
				[now?.shared, now?.machineFolders.map(({ writes }) => writes)],
				[false, ["each"]],
			)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says the agents' host could not be reached, and nothing starts until it can", async () => {
		const { layer } = world((made) => {
			made.hosted.make(
				{ id: MAX, name: "Max", emoji: "🦊", instructions: "" },
				person(BEA, 3),
				null,
			)
			made.hosted.made(MAX, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 4)
		}, UNREACHED)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheBot, {})
			yield* page.expect(Locator.text(HOST_UNREACHABLE_BOTS)).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN: these were only in the list of connected apps, where a bot made here does not belong
	it("is paused and resumed, and let change things or only read, in its settings", async () => {
		const { board, layer } = world((made) => {
			made.hosted.make(
				{ id: MAX, name: "Max", emoji: "🦊", instructions: "" },
				person(BEA, 3),
				null,
			)
			made.hosted.made(MAX, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 4)
			made.watches.add(
				{
					id: `watch_${"1".repeat(32)}`,
					bot: MAX,
					prompt: "Look into it and tell me.",
					phrase: "Outage",
				},
				person(BEA, 5),
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ItsSettings, {})
			// SEEN: a switch's row said what it does only while it was off the usual. Each says it
			// steadily, as a row in Settings does
			for (const says of [CHOICE_HINTS.pausedHere, CHOICE_HINTS.mayWrite]) {
				yield* page.expect(Locator.text(says)).toExist()
			}
			yield* page.click(HtmlLocator.role("switch", { name: "Pause" }))
			yield* page.expect(Locator.text(CHOICE_HINTS.pausedHere)).toExist()
			assert.strictEqual(board.bots.get(MAX)?.paused, true)
			yield* page.click(HtmlLocator.role("switch", { name: "Pause" }))
			yield* page.expect(Locator.text(CHOICE_HINTS.pausedHere)).toExist()
			assert.strictEqual(board.bots.get(MAX)?.paused, false)
			yield* page.click(HtmlLocator.role("switch", { name: "Let it change things" }))
			yield* page.expect(Locator.text(CHOICE_HINTS.mayWrite)).toExist()
			assert.strictEqual(board.bots.get(MAX)?.mayWrite, false)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says what it has used, in all its chats and in each, once a turn's use is counted", async () => {
		const { layer } = world((made) => {
			made.hosted.make(
				{ id: MAX, name: "Max", emoji: "🦊", instructions: "" },
				person(BEA, 3),
				null,
			)
			made.hosted.made(MAX, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 4)
			made.hosted.startChat({ id: CHAT, bot: MAX, text: "What is stuck?" }, person(BEA, 5))
			made.hosted.startChat({ id: OTHER, bot: MAX, text: "And today?" }, person(BEA, 6))
			// one chat's turn ended and was counted; the other has not ended a turn
			made.hosted.used(CHAT, 11_620)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheBot, {})
			yield* (
				page
					.expect(HtmlLocator.role("note", { name: "What Max has used" }))
					// of its two chats, one has a count: said so, not "in 1 chat" above a list of two
					.toHaveText("Used 11.6K tokens, counted in 1 of its 2 chats.")
			)
			// each chat's own count is on its row's hover, not in its line
			yield* page.expect(Locator.text("11.6K tokens", { exact: false })).toHaveCount(1)
			yield* page
				.expect(HtmlLocator.role("link", { name: /What is stuck\?/u }))
				.toHaveAttribute("title", "11.6K tokens")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("numbers the chats it used tokens in as the chats they are: all of them, or some of all", () => {
		assert.strictEqual(usedWords([{ tokens: 900 }]), "Used 900 tokens in 1 chat.")
		assert.strictEqual(
			usedWords([{ tokens: 1000 }, { tokens: 2000 }]),
			"Used 3K tokens in 2 chats.",
		)
		assert.strictEqual(
			usedWords([{ tokens: 1000 }, { tokens: 0 }, { tokens: 0 }]),
			"Used 1K tokens, counted in 1 of its 3 chats.",
		)
	})

	it("lists its chats, each a link saying how it stands and when it last moved", async () => {
		const { layer } = world((made) => {
			made.hosted.make(
				{ id: MAX, name: "Max", emoji: "🦊", instructions: "" },
				person(BEA, 3),
				null,
			)
			made.hosted.made(MAX, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 4)
			made.hosted.startChat({ id: CHAT, bot: MAX, text: "What is stuck?" }, person(BEA, 5))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheBot, {})
			const chat = HtmlLocator.role("link", { name: /What is stuck\?/u })
			yield* page.expect(chat).toHaveAttribute("href", `/bots/chats/${CHAT}`)
			yield* page.expect(chat).toHaveText(/starting · /u)
			// a row names its state only when it is not the usual rest
			assert.strictEqual(chatState({ run: "r1", failure: null, standing: "idle" }), null)
			assert.strictEqual(chatState({ run: "r1", failure: null, standing: "working" }), "working")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

// What the page is doing with its bot, one thing at a time, driven as a person drives it.

/** What an ask comes back with is left aside: a scene matches it by its arguments. */
const asked = Command.match({ onSuccess: () => "done", onFailure: () => "failed" })

/** Bea's bots on a board of her own: Max, made and ready. */
const hers = () => {
	const board = makeBoard(memory())
	board.people.join(BEA, "Bea", person(BEA, 1))
	board.hosted.make(
		{ id: MAX, name: "Max", emoji: "🦊", instructions: "Keep the board tidy." },
		person(BEA, 3),
		null,
	)
	board.hosted.made(MAX, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 4)
	return board.hosted.of(BEA)
}

/** A bot nobody has spent anything with, and with no limit. */
const NO_SPEND = { month: null, standing: { _tag: "None" }, tasks: [] } as const

// SEEN: "No earlier conversations with Max." stood beside a bot that had chats, while they were being read
it("shows no list of chats for a bot with none, only once its chats have been read", () => {
	const bots = hers()
	Effect.runSync(
		Effect.scoped(
			Effect.map(HtmlScene.make(BotHome, { id: MAX }), (s) => {
				s.loaded("bots", bots)
					.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
					.loaded("shared", [])
					.loaded("people", [])
					.loaded("models", ["anthropic/model-1"])
					.loaded("watches", [])
					.loaded("automations", [])
					.expectMount(DialogFrame({}))
					.expect(Locator.text("Reading…"))
					.toExist()
					.expect(Locator.text("No earlier conversations with Max."))
					.toBeAbsent()
					.expect(HtmlLocator.role("region", { name: "On its own" }))
					.toBeAbsent()
					.expect(more)
					.toBeAbsent()
					.loaded("chats", [])
					.expect(more)
					.toExist()
					// none: no heading for a list of nothing, which keeps a new bot's page short
					.expect(Locator.text("Earlier conversations"))
					.toBeAbsent()
					.expect(Locator.text("Reading…"))
					.toBeAbsent()
			}),
		),
	)
})

const home = () => {
	const bots = hers()
	return Effect.map(HtmlScene.make(BotHome, { id: MAX }), (s) =>
		s
			.loaded("bots", bots)
			.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
			.loaded("shared", [])
			.loaded("people", [])
			.loaded("chats", [])
			.loaded("watches", [])
			.loaded("automations", [])
			.loaded("models", ["anthropic/model-1"])
			.expectMount(DialogFrame({})),
	)
}
const scene = (work: (s: Effect.Success<ReturnType<typeof home>>) => void) =>
	Effect.runSync(Effect.scoped(Effect.map(home(), work)))

/** Its settings, over the same board: every part of them a component of its own. */
const settingsHome = () => {
	const bots = hers()
	return Effect.map(HtmlScene.make(BotSettings, { id: MAX }), (s) =>
		s
			.loaded("bots", bots)
			.loaded("shared", [])
			.loaded("people", [])
			.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
			.loaded("spend", NO_SPEND)
			.loaded("models", ["anthropic/model-1"]),
	)
}
const settingsScene = (work: (s: Effect.Success<ReturnType<typeof settingsHome>>) => void) =>
	Effect.runSync(Effect.scoped(Effect.map(settingsHome(), work)))

const button = (name: string) => HtmlLocator.role("button", { name })
const question = HtmlLocator.role("dialog", { name: "Retire Max?" })
const field = HtmlLocator.role("textbox", { name: "Instructions" })
const send = { _tag: "Sent", text: "What is stuck?", mode: null, queued: false } as const

/** A chat's link on the page, by words of its title. */
const chatLink = (name: string) => HtmlLocator.role("link", { name: new RegExp(name, "u") })

describe("finding one of a bot's chats", () => {
	// SEEN: with more chats than the sidebar lists, one could only be found by reading them all
	it("narrows the chats read by title, as typed in any case, and says so when none has it", () => {
		const board = makeBoard(memory())
		board.people.join(BEA, "Bea", person(BEA, 1))
		board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, person(BEA, 3), null)
		board.hosted.made(MAX, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 4)
		const asks = [
			"What is stuck?",
			"Weekly report",
			"Plan the launch",
			"Tidy the board",
			"Notes for Ada",
		]
		for (const [at, text] of [...asks, "One", "Two", "Three", "Four"].entries()) {
			board.hosted.startChat(
				{ id: `chat_${String(at + 1).repeat(32)}`, bot: MAX, text },
				person(BEA, 10 + at),
			)
		}
		const chats = board.hosted.chats(MAX, BEA)
		assert.strictEqual(chats.length, 9)
		const find = HtmlLocator.role("searchbox", { name: "Find a chat with Max" })
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(BotHome, { id: MAX }), (s) => {
					s.loaded("bots", board.hosted.of(BEA))
						.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
						.loaded("shared", [])
						.loaded("people", [])
						.loaded("models", ["anthropic/model-1"])
						.loaded("watches", [])
						.loaded("automations", [])
						// as few as the sidebar lists: nothing to find them with
						.loaded("chats", chats.slice(0, 2))
						.expectMount(DialogFrame({}))
						.expect(find)
						.toBeAbsent()
						.loaded("chats", chats)
						.type(find, "STUCK")
						.expect(chatLink("What is stuck"))
						.toExist()
						.expect(chatLink("Weekly report"))
						.toBeAbsent()
						.type(find, "the")
						.expect(chatLink("Plan the launch"))
						.toExist()
						.expect(chatLink("Tidy the board"))
						.toExist()
						.expect(chatLink("What is stuck"))
						.toBeAbsent()
						.type(find, "invoices")
						.expect(
							Locator.text(`None of Max's earlier conversations has "invoices" in its title.`),
						)
						.toExist()
						.type(find, "")
						.expect(chatLink("Weekly report"))
						.toExist()
				}),
			),
		)
	})
})

describe("what a bot remembers", () => {
	const region = HtmlLocator.role("region", { name: "Memory" })
	const kept = (board: ReturnType<typeof makeBoard>) =>
		board.botNotes.remember("people/bea.md", "# Bea\nShort PRs.", {
			by: MAX,
			kind: "agent",
			for: BEA,
			door: "mcp",
			at: 6,
		})

	it("lists its notes for its person alone, who reads one, corrects it, and undoes the change", async () => {
		let held: ReturnType<typeof makeBoard> | undefined
		const { layer } = world((made) => {
			held = made
			made.hosted.make(
				{ id: MAX, name: "Max", emoji: "🦊", instructions: "" },
				person(BEA, 3),
				null,
			)
			made.hosted.made(MAX, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 4)
			kept(made)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ItsSettings, {})
			yield* page.expect(Locator.inside(region, Locator.text("people/bea.md"))).toExist()
			yield* page
				.expect(
					Locator.inside(
						region,
						Locator.text("Only you and Max read these notes", { exact: false }),
					),
				)
				.toExist()
			// the old notice that notes were once readable by the team is gone
			yield* page
				.expect(
					Locator.inside(region, Locator.text("Notes are private from here on", { exact: false })),
				)
				.toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Read and edit people/bea.md" }))
			const text = HtmlLocator.role("textbox", { name: "Its text" })
			yield* page.expect(text).toHaveValue("# Bea\nShort PRs.")
			yield* page.type(text, "# Bea\nShort PRs, and no Fridays.")
			yield* page.click(HtmlLocator.role("button", { name: "Save note" }))
			assert.strictEqual(
				held?.botNotes.get(MAX, BEA, "people/bea.md")?.text,
				"# Bea\nShort PRs, and no Fridays.",
			)
			// the change is on the list, and the newest of a note can be undone
			yield* page.click(HtmlLocator.role("button", { name: "Changes" }))
			yield* page.click(HtmlLocator.role("button", { name: "Undo the change to people/bea.md" }))
			assert.strictEqual(held?.botNotes.get(MAX, BEA, "people/bea.md")?.text, "# Bea\nShort PRs.")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("makes a note its person adds, and drops one", async () => {
		let held: ReturnType<typeof makeBoard> | undefined
		const { layer } = world((made) => {
			held = made
			made.hosted.make(
				{ id: MAX, name: "Max", emoji: "🦊", instructions: "" },
				person(BEA, 3),
				null,
			)
			made.hosted.made(MAX, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 4)
			kept(made)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ItsSettings, {})
			yield* page.click(HtmlLocator.role("button", { name: "Add a note" }))
			yield* page.type(HtmlLocator.role("textbox", { name: "Path" }), "how-we-deploy.md")
			yield* page.type(HtmlLocator.role("textbox", { name: "The note" }), "Fridays are quiet.")
			yield* page.click(HtmlLocator.role("button", { name: "Save note" }))
			assert.strictEqual(
				held?.botNotes.get(MAX, BEA, "how-we-deploy.md")?.text,
				"Fridays are quiet.",
			)
			yield* page.click(HtmlLocator.role("button", { name: "Read and edit how-we-deploy.md" }))
			yield* page.click(HtmlLocator.role("button", { name: "Drop how-we-deploy.md" }))
			assert.isUndefined(held?.botNotes.get(MAX, BEA, "how-we-deploy.md"))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("what of its settings waits for its person", () => {
	const STUDIO = `machine_${"1".repeat(32)}`
	/** Max, made, with `set` done to it, and nothing said to it. */
	const withSet = (set: (made: ReturnType<typeof makeBoard>) => void) =>
		world(
			(made) => {
				made.hosted.make(
					{ id: MAX, name: "Max", emoji: "🦊", instructions: "" },
					person(BEA, 3),
					null,
				)
				made.hosted.made(MAX, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 4)
				set(made)
			},
			["anthropic/model-1"],
		)
	const said = (
		name: string,
		set: (made: ReturnType<typeof makeBoard>) => void,
		words: string,
		act: string,
		href: string,
	) =>
		it(`says ${name} on its page, with the way to it`, async () => {
			const { layer } = withSet(set)
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(TheBot, {})
				yield* page.expect(Locator.inside(toSee, Locator.text(words, { exact: false }))).toExist()
				yield* page
					.expect(Locator.inside(toSee, HtmlLocator.role("link", { name: act })))
					.toHaveAttribute("href", href)
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		})

	said(
		"that it is paused",
		(made) => made.bots.set(MAX, "paused", true, person(BEA, 5)),
		"Paused, it stops in the middle of a chat or a task, answers no chat",
		"Resume it",
		`/bots/yours/${MAX}/settings#may-do`,
	)
	said(
		"that it reached its limit",
		(made) => {
			made.hosted.edit(MAX, { limit: 5_000_000 }, person(BEA, 5))
			made.botBudgets.kept(
				{ bot: MAX, agent: "host-agent" },
				{ budget: "bdg_1", limit: 5_000_000, spent: 5_000_000 },
				Date.now(),
			)
		},
		"It stopped: it reached its monthly limit of $5.00.",
		"Raise the limit",
		`/bots/yours/${MAX}/settings#costs`,
	)
	said(
		"that an app it uses waits for its tools to be confirmed",
		(made) => {
			made.connections.start(
				{ id: "c1", owner: MAX, server: "https://tools.example.com/mcp" },
				person(BEA, 5),
				"k-c1",
			)
			made.connections.checked(
				"c1",
				{ attempt: 1, ok: true, tools: [{ name: "search", description: "", readOnly: true }] },
				6,
			)
		},
		"tools to confirm",
		"Open Connections",
		"/bots/connections",
	)
	said(
		"that its machine is gone",
		(made) => {
			made.machines.connect({ id: STUDIO, name: "Studio" }, person(BEA, 4))
			made.machines.saidRunsBots(STUDIO, true)
			made.hosted.edit(
				MAX,
				{ engine: { machine: STUDIO, tool: "claude", name: "Claude" } },
				person(BEA, 5),
			)
			made.machines.revoke(STUDIO, person(BEA, 6))
		},
		"Its machine is no longer connected",
		"See where it runs",
		`/bots/yours/${MAX}/settings#runs-on`,
	)

	it("says nothing where nothing waits, and leads to its settings all the same", async () => {
		const { layer } = withSet(() => {})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheBot, {})
			yield* page.expect(toSee).toBeAbsent()
			yield* page
				.expect(HtmlLocator.role("link", { name: "Settings" }))
				.toHaveAttribute("href", `/bots/yours/${MAX}/settings`)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN: the page went on saying Ready, inviting a message. Paused, its header says so
	it("is Paused at its top, not Ready", async () => {
		const { layer } = withSet((made) => made.bots.set(MAX, "paused", true, person(BEA, 5)))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheBot, {})
			yield* page.expect(Locator.text("Paused")).toExist()
			yield* page.expect(Locator.text("Ready")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("shows its watches at once, with no conversation yet", async () => {
		const { layer } = withSet((made) =>
			made.watches.add(
				{
					id: `watch_${"1".repeat(32)}`,
					bot: MAX,
					prompt: "Look into it and tell me.",
					phrase: "Outage",
				},
				person(BEA, 5),
			),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheBot, {})
			yield* page.expect(HtmlLocator.role("region", { name: "Watches" })).toExist()
			yield* page.expect(more).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("what a bot is at now", () => {
	it("holds an old conversation that waits for its person behind any number of newer ones", async () => {
		const { layer } = world((made) => {
			made.hosted.make(
				{ id: MAX, name: "Max", emoji: "🦊", instructions: "" },
				person(BEA, 3),
				null,
			)
			made.hosted.made(MAX, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 4)
			made.hosted.startChat({ id: CHAT, bot: MAX, text: "What is stuck?" }, person(BEA, 5))
			made.hosted.attach(CHAT, "run_1", 6)
			made.hosted.stood(CHAT, "waiting", 7)
			for (let n = 0; n < CHATS_SPEAKING; n++) {
				const id = `chat_newer00${n}`
				made.hosted.startChat({ id, bot: MAX, text: `Newer ${n}` }, person(BEA, 10 + n))
				made.hosted.attach(id, `run_newer_${n}`, 20 + n)
				made.hosted.stood(id, "idle", 30 + n)
			}
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheBot, {})
			yield* page
				.expect(HtmlLocator.role("region", { name: "Now" }))
				.toHaveText(/What is stuck\?[^]*waiting for you/u)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("stands at the top of its page, what waits for its person first, each a link to its chat", async () => {
		const { layer } = world((made) => {
			made.hosted.make(
				{ id: MAX, name: "Max", emoji: "🦊", instructions: "" },
				person(BEA, 3),
				null,
			)
			made.hosted.made(MAX, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 4)
			made.hosted.startChat({ id: CHAT, bot: MAX, text: "What is stuck?" }, person(BEA, 5))
			made.hosted.startChat({ id: OTHER, bot: MAX, text: "And today?" }, person(BEA, 6))
			made.hosted.attach(CHAT, "run_1", 7)
			made.hosted.stood(CHAT, "waiting", 8)
			made.hosted.attach(OTHER, "run_2", 9)
			made.hosted.stood(OTHER, "working", 10)
		})
		const now = HtmlLocator.role("region", { name: "Now" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheBot, {})
			yield* page
				.expect(Locator.inside(now, HtmlLocator.role("link", { name: /What is stuck\?/u })))
				.toHaveAttribute("href", `/bots/chats/${CHAT}`)
			yield* page
				.expect(now)
				.toHaveText(/What is stuck\?[^]*waiting for you[^]*And today\?[^]*working/u)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("a bot that runs on its person's computer", () => {
	it("says so at its top, not the service's model, and beside its apps what it goes without there", async () => {
		const machine = `machine_${"1".repeat(32)}`
		const { layer } = world(
			(made) => {
				made.hosted.make(
					{ id: MAX, name: "Max", emoji: "🦊", instructions: "" },
					person(BEA, 3),
					null,
				)
				made.hosted.made(MAX, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 4)
				made.machines.connect({ id: machine, name: "Studio" }, person(BEA, 4))
				made.machines.saidRunsBots(machine, true)
				made.hosted.edit(
					MAX,
					{ engine: { machine, tool: "claude", name: "Claude" } },
					person(BEA, 5),
				)
			},
			["anthropic/model-1"],
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheBot, {})
			yield* page.expect(Locator.text("Runs on your computer, with Claude")).toExist()
			yield* page.expect(Locator.text("Model: Model 1")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ItsSettings, {})
			yield* page
				.expect(
					Locator.inside(
						HtmlLocator.role("region", { name: "What it may use" }),
						Locator.text("it has none of these apps or secrets", { exact: false }),
					),
				)
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("a new bot's page", () => {
	it("is short: what it can do on its own is folded, and how it is set up is its Settings", () => {
		scene((s) => {
			s.expect(HtmlLocator.role("region", { name: "What it may do" }))
				.toBeAbsent()
				.expect(HtmlLocator.role("region", { name: "On its own" }))
				.toBeAbsent()
				.expect(HtmlLocator.role("button", { name: /^More about Max/u }))
				.toHaveAttribute("aria-expanded", "false")
				.click(more)
				.resolve(HtmlCommand.ScrollIntoView, { found: true })
				.expect(HtmlLocator.role("button", { name: /^More about Max/u }))
				.toHaveAttribute("aria-expanded", "true")
				.expect(HtmlLocator.role("region", { name: "On its own" }))
				.toExist()
		})
		settingsScene((s) => {
			for (const name of [
				"Sharing",
				"What it runs on",
				"What it may do",
				"What it may use",
				"What it knows how to do",
				"What it costs",
				"Memory",
				"Chat app",
				"Template",
				"File",
			]) {
				s.expect(HtmlLocator.role("region", { name })).toExist()
			}
		})
	})
})

describe("a bot offered as a template", () => {
	it("is offered when its person says so, and says what a copy gets and what it doesn't", () => {
		settingsScene((s) => {
			s.expect(Locator.text("Offer Max to teammates as a template"))
				.toExist()
				.click(HtmlLocator.role("switch", { name: "Offer as a template" }))
				.expectExact(EditHostedBot.make({ id: MAX, edit: { offered: true } }).pipe(asked))
				.fail(EditHostedBot, new Refused({ tag: "Unavailable", message: "Not now." }))
				.expect(Locator.text("Not now."))
				.toExist()
		})
	})
})

// BOTS-15: a new bot speaks first and offers ways to begin
describe("a bot with no conversation yet", () => {
	it("asks what it should help with, and a starter fills the box for its person to change and send", async () => {
		const { layer } = world((made) => {
			made.hosted.make(
				{ id: MAX, name: "Max", emoji: "🦊", instructions: "" },
				person(BEA, 3),
				null,
			)
			made.hosted.made(MAX, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 4)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheBot, {})
			yield* page.expect(Locator.text("What should I help you with?", { exact: false })).toExist()
			const box = HtmlLocator.role("textbox", { name: "Message Max" })
			yield* page.expect(box).toHaveValue("")
			yield* page.click(HtmlLocator.role("button", { name: "Summarise my day at 9" }))
			yield* page.expect(box).toHaveValue("Summarise my day at 9")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("a bot's model", () => {
	const picker = HtmlLocator.role("combobox", { name: "Model" })
	// SEEN: a bot's model was picked when it was made, and could not be changed after
	it("is changed by its person on its page, one change at a time, and says why when it can't", () => {
		// Max as the board has it once the change is made
		const [changed] = hers()
		assert.isDefined(changed)
		settingsScene((s) => {
			s.loaded("models", ["anthropic/model-1", "anthropic/model-2"])
				.expect(picker)
				.toHaveValue("")
				.change(picker, "anthropic/model-2")
				.expectExact(
					EditHostedBot.make({ id: MAX, edit: { model: "anthropic/model-2" } }).pipe(asked),
				)
				.expect(picker)
				.toHaveValue("anthropic/model-2")
				.expect(Locator.text("Changing its model…"))
				.toExist()
				.expect(picker)
				.toBeDisabled()
				.fail(EditHostedBot, new Refused({ tag: "Unavailable", message: "Not now." }))
				.expect(Locator.text("Not now."))
				.toExist()
				.expect(picker)
				.toBeDisabled(false)
				// SEEN: a refused pick still showed the model picked, not the one it runs on
				.expect(picker)
				.toHaveValue("")
				// back to the usual one: the host's first, as when it was made with none picked
				.change(picker, "")
				.expectExact(EditHostedBot.make({ id: MAX, edit: { model: null } }).pipe(asked))
				.resolve(EditHostedBot, changed)
				.expect(Locator.text("Changing its model…"))
				.toBeAbsent()
		})
	})

	// SEEN: with one model listed, the page drew a picker with one choice and nothing to pick
	it("offers no picker while the host lists one model only, and says which it runs on", () => {
		settingsScene((s) => {
			s.loaded("models", ["anthropic/model-1"])
				.expect(picker)
				.toBeAbsent()
				.expect(
					Locator.inside(
						HtmlLocator.role("region", { name: "What it runs on" }),
						Locator.text("Model 1"),
					),
				)
				.toExist()
				.loaded("models", ["anthropic/model-1", "anthropic/model-2"])
				.expect(picker)
				.toExist()
		})
	})

	// KIR-832: the model it runs on is said at the top of its page, in words; whose it is, where it is set
	it("says the model it runs on and whose it is, though the host lists it twice by two routes", () => {
		const routes = ["claude-sonnet-5-5", "cloudflare-ai-gateway/claude-sonnet-5-5"]
		scene((s) => {
			s.loaded("models", routes).expect(Locator.text("Model: Claude Sonnet 5.5")).toExist()
		})
		settingsScene((s) => {
			s.loaded("models", routes)
				// one model, offered by two routes: nothing to pick, and it is said instead
				.expect(picker)
				.toBeAbsent()
				.expect(Locator.text("Claude Sonnet 5.5"))
				.toExist()
				.expect(Locator.text("Anthropic. The usual one."))
				.toExist()
		})
	})

	it("says a model picked for the bot, and the route it is reached by", () => {
		settingsScene((s) => {
			s.loaded("models", ["anthropic/model-1", "cloudflare-ai-gateway/claude-sonnet-5-5"])
				.expect(picker)
				.toHaveValue("")
				.expect(Locator.text("Anthropic. The usual one."))
				.toExist()
				.change(picker, "cloudflare-ai-gateway/claude-sonnet-5-5")
				.expectExact(
					EditHostedBot.make({
						id: MAX,
						edit: { model: "cloudflare-ai-gateway/claude-sonnet-5-5" },
					}).pipe(asked),
				)
				.expect(Locator.text("Anthropic via AI Gateway. Changing its model…"))
				.toExist()
				.fail(EditHostedBot, new Refused({ tag: "Unavailable", message: "Not now." }))
		})
	})
})

describe("a bot shared with teammates", () => {
	it("says who can chat with it on its page, and in its settings what sharing gives them", () => {
		scene((s) => {
			s.expect(Locator.text("Only you can chat with Max.")).toExist()
		})
		settingsScene((s) => {
			s.expect(
				Locator.text(
					"Once shared, each teammate chats with Max in chats of their own. In a teammate's conversation the bot acts for that teammate, and what it writes is marked as from outside, whatever its owner set. They can read its instructions, and change them, its name and its look, so keep anything private out of those. Its watches, automations, memory and connected apps stay yours. You see what their chats cost, not what they say. Any member can still name Max in a message or give it an issue: it then works for you.",
				),
			).toExist()
		})
	})

	it("opens for a teammate to chat with: whose it is, what they can do, and what they may change", () => {
		const ADA = "ada@example.com"
		const board = makeBoard(memory())
		board.people.join(ADA, "Ada", person(ADA, 1))
		board.people.invite(BEA, person(ADA, 1))
		board.people.join(BEA, "Bea", person(BEA, 1))
		board.hosted.make(
			{ id: MAX, name: "Max", emoji: "🦊", instructions: "Keep the board tidy." },
			person(ADA, 3),
			null,
		)
		board.hosted.made(MAX, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 4)
		board.hosted.edit(MAX, { shared: true }, person(ADA, 5))
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(BotHome, { id: MAX }), (s) => {
					s.loaded("bots", board.hosted.of(BEA))
						.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
						.loaded("shared", board.hosted.sharedWith(BEA))
						.loaded("people", board.people.list())
						.loaded("chats", [])
						.loaded("models", ["anthropic/model-1"])
						.loaded("watches", [])
						.loaded("automations", [])
						.expectMount(DialogFrame({}))
						.expect(
							Locator.text(
								"Ada shares Max with you. In a teammate's conversation the bot acts for that teammate, and what it writes is marked as from outside, whatever its owner set. Whoever it is shared with may name it and change what it is told; its watches, automations and memory are Ada's.",
							),
						)
						.toExist()
						.expect(Locator.text("Ada's · Ready"))
						.toExist()
						// its instructions to read and, as any member's, to change; nothing of its person's to remove
						.expect(Locator.text("Keep the board tidy."))
						.toExist()
						.expect(button("Retire"))
						.toBeAbsent()
						.expect(button("Change"))
						.toExist()
						// nor is it told who else has it
						.expect(Locator.text("can chat with Max.", { exact: false }))
						.toBeAbsent()
						.expect(HtmlLocator.role("region", { name: "On its own" }))
						.toBeAbsent()
						// its notes are its person's alone: a teammate sees none of them, nor the place for them
						.expect(HtmlLocator.role("region", { name: "Memory" }))
						.toBeAbsent()
						.expect(HtmlLocator.role("region", { name: "What it runs on" }))
						.toBeAbsent()
						// what it did is its person's to read; its costs, and their own voice and chat app, are theirs too
						.expect(HtmlLocator.role("link", { name: "Activity" }))
						.toBeAbsent()
						.expect(HtmlLocator.role("link", { name: "Settings" }))
						.toExist()
				}),
			),
		)
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(BotSettings, { id: MAX }), (s) => {
					s.loaded("bots", board.hosted.of(BEA))
						.loaded("shared", board.hosted.sharedWith(BEA))
						.loaded("people", board.people.list())
						.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
						.loaded("spend", NO_SPEND)
						.loaded("models", ["anthropic/model-1"])
						.expect(Locator.text("How Max works is set by Ada, who shares it with you."))
						.toExist()
						.expect(HtmlLocator.role("region", { name: "What it costs" }))
						.toExist()
						.expect(HtmlLocator.role("region", { name: "Chat app" }))
						.toExist()
					for (const name of ["Sharing", "What it runs on", "What it may do", "Memory", "File"]) {
						s.expect(HtmlLocator.role("region", { name })).toBeAbsent()
					}
				}),
			),
		)
	})
})

describe("a bot's page, read by a viewer", () => {
	const ADA = "ada@example.com"
	for (const owner of [BEA, ADA]) {
		it(`reads ${owner === BEA ? "their own bot" : "a teammate's"}, and offers nothing the board would refuse`, async () => {
			const { board, layer } = world((made) => {
				made.people.join(ADA, "Ada", person(ADA, 2), true)
				made.hosted.make(
					{ id: MAX, name: "Max", emoji: "🦊", instructions: "Keep the board tidy." },
					person(owner, 3),
					null,
				)
				made.hosted.made(MAX, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 4)
				made.hosted.edit(MAX, { shared: true }, person(owner, 5))
			})
			board.people.setRole(ADA, "owner", person(BEA, 6))
			board.people.setRole(BEA, "viewer", person(ADA, 7))
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(TheBot, {})
				yield* TestHost.settle
				yield* page.expect(Locator.text("Keep the board tidy.")).toExist()
				yield* page.expect(more).toBeAbsent()
				for (const name of ["Edit", "Duplicate", "Retire", "Change", "Summarise my day at 9"]) {
					yield* page.expect(button(name)).toBeAbsent()
				}
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(ItsSettings, {})
				yield* TestHost.settle
				yield* page
					.expect(HtmlLocator.role("region", { name: "Memory" }))
					.toHaveCount(owner === BEA ? 1 : 0)
				yield* page.expect(HtmlLocator.role("switch")).toBeAbsent()
				yield* page.expect(HtmlLocator.role("combobox", { name: "Model" })).toBeAbsent()
				yield* page.expect(HtmlLocator.role("form", { name: "Monthly limit" })).toBeAbsent()
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		})
	}
})

describe("a shared bot that failed", () => {
	it("tells a teammate its person needs to look at it, never why, and offers nothing to retry", () => {
		const ADA = "ada@example.com"
		const board = makeBoard(memory())
		board.people.join(ADA, "Ada", person(ADA, 1))
		board.people.invite(BEA, person(ADA, 1))
		board.people.join(BEA, "Bea", person(BEA, 1))
		board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, person(ADA, 3), null)
		board.hosted.made(MAX, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 4)
		board.hosted.edit(MAX, { shared: true }, person(ADA, 5))
		board.hosted.failed(MAX, "The host said: vault vlt_owner is over its limit", 6)
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(BotHome, { id: MAX }), (s) => {
					s.loaded("bots", board.hosted.of(BEA))
						.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
						.loaded("shared", board.hosted.sharedWith(BEA))
						.loaded("people", board.people.list())
						.loaded("chats", [])
						.loaded("models", ["anthropic/model-1"])
						.loaded("watches", [])
						.loaded("automations", [])
						.expectMount(DialogFrame({}))
						.expect(
							Locator.text("Max isn't working right now. Ada, its person, needs to look at it."),
						)
						.toExist()
						.expect(Locator.text("vlt_owner"))
						.toBeAbsent()
						.expect(button("Try again"))
						.toBeAbsent()
				}),
			),
		)
	})
})

describe("a bot its host forgot", () => {
	it("tells its person it was made again on the host, and a teammate nothing of it", () => {
		const ADA = "ada@example.com"
		const board = makeBoard(memory())
		board.people.join(ADA, "Ada", person(ADA, 1))
		board.people.invite(BEA, person(ADA, 1))
		board.people.join(BEA, "Bea", person(BEA, 1))
		board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, person(ADA, 3), null)
		board.hosted.made(MAX, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 4)
		board.hosted.edit(MAX, { shared: true }, person(ADA, 5))
		board.hosted.hostLost(MAX, "host-agent", 6)
		board.hosted.made(MAX, { agent: "host-agent-2", vault: "host-vault-2", keyDigest: "d2" }, 7)
		const said = Locator.text("kira set it up again")
		// its person is told; a teammate isn't
		for (const [viewer, told] of [
			[ADA, true],
			[BEA, false],
		] as const) {
			Effect.runSync(
				Effect.scoped(
					Effect.map(HtmlScene.make(BotHome, { id: MAX }), (s) => {
						const shown = s
							.loaded("bots", board.hosted.of(viewer))
							.loaded("me", { email: viewer, name: "Viewer", prefix: "KIR" })
							.loaded("shared", board.hosted.sharedWith(viewer))
							.loaded("people", board.people.list())
							.loaded("chats", [])
							.loaded("models", ["anthropic/model-1"])
							.loaded("watches", [])
							.loaded("automations", [])
							.expectMount(DialogFrame({}))
							.expect(said)
						if (told) {
							shown.toExist()
						} else {
							shown.toBeAbsent()
						}
					}),
				),
			)
		}
	})
})

describe("a chat started with files", () => {
	it("sends them ahead of the chat, then starts it under their id, saying where they are", () => {
		const file = new File(["%PDF"], "report.pdf", { type: "application/pdf" })
		const composer = `new-chat:${MAX}`
		scene((s) => {
			s.childEmit(Composer, composer, {
				_tag: "Attached",
				names: ["report.pdf"],
				files: [{ id: "f1", name: "report.pdf", type: "application/pdf", size: 4, preview: null }],
				added: [{ id: "f1", file }],
			})
				.childEmit(Composer, composer, {
					_tag: "Sent",
					text: "Sum this up",
					mode: null,
					queued: false,
					files: [
						{ id: "f1", name: "report.pdf", type: "application/pdf", size: 4, preview: null },
					],
				})
				.expectExact(
					HoldForNewChat.make({ text: "Sum this up", files: [file] }).pipe(
						Command.match({
							onSuccess: (_: { readonly id: string; readonly text: string }) => "held",
							onFailure: (_: string) => "failed",
						}),
					),
				)
				.resolve(HoldForNewChat, {
					id: CHAT,
					text: "Sum this up",
					attached: [{ name: "report.pdf", size: 4, path: "/mnt/session/uploads/a/report.pdf" }],
				})
				.expectExact(
					StartBotChat.make({
						bot: MAX,
						text: "Sum this up",
						attached: [{ name: "report.pdf", size: 4, path: "/mnt/session/uploads/a/report.pdf" }],
						id: CHAT,
						main: true,
					}).pipe(asked),
				)
				// the chat can't start: the composer is told why and keeps the message, and the page
				// still holds its files, so sending it again sends them again (they were let go of)
				.fail(StartBotChat, new Refused({ tag: "Unavailable", message: "Not now." }))
				.childEmit(Composer, composer, {
					_tag: "Sent",
					text: "Sum this up",
					mode: null,
					queued: false,
					files: [
						{ id: "f1", name: "report.pdf", type: "application/pdf", size: 4, preview: null },
					],
				})
				.expectExact(
					HoldForNewChat.make({ text: "Sum this up", files: [file] }).pipe(
						Command.match({
							onSuccess: (_: { readonly id: string; readonly text: string }) => "held",
							onFailure: (_: string) => "failed",
						}),
					),
				)
				.fail(HoldForNewChat, "Couldn't reach the server.")
		})
	})
})

describe("what the page is doing with its bot", () => {
	it("asks before retiring, and a cancel leaves the page as it was, asking nothing", () => {
		scene((s) => {
			s.expect(question)
				.toBeAbsent()
				.click(button("Retire"))
				.expect(question)
				.toHaveText(/can't act in kira/u)
				.expect(question)
				.toHaveText(/Every conversation with it stays to read/u)
				.click(button("Cancel"))
				.expectNone()
				.expect(question)
				.toBeAbsent()
				.expect(field)
				.toBeAbsent()
				.expect(button("Change"))
				.toExist()
		})
	})

	it("changes its instructions: open, typed, cancelled back to what it was told; saved, the edit is asked", () => {
		const [max] = hers()
		if (max === undefined) {
			throw new Error("The bot was not made.")
		}
		scene((s) => {
			s.click(button("Change"))
				.resolve(HtmlCommand.Focus, { found: true })
				.expect(field)
				.toHaveValue("Keep the board tidy.")
				.type(field, "Close what is done.")
				// changed, the way back drops the change, and says so
				.click(button("Discard"))
				.expectNone()
				.expect(field)
				.toBeAbsent()
				.expect(Locator.text("Keep the board tidy."))
				.toExist()
				.click(button("Change"))
				.resolve(HtmlCommand.Focus, { found: true })
				.type(field, " Close what is done. ")
				.click(button("Save"))
				.expectExact(
					EditHostedBot.make({ id: MAX, edit: { instructions: "Close what is done." } }).pipe(
						asked,
					),
				)
				.resolve(EditHostedBot, max)
				.expect(field)
				.toBeAbsent()
		})
	})

	it("keeps an unsaved change open under the question about retiring it", () => {
		scene((s) => {
			s.click(button("Change"))
				.resolve(HtmlCommand.Focus, { found: true })
				.type(field, "Close what is done.")
				.click(button("Retire"))
				.expect(question)
				.toExist()
				.click(Locator.inside(question, button("Cancel")))
				.expect(question)
				.toBeAbsent()
				.expect(field)
				.toHaveValue("Close what is done.")
		})
	})

	it("says why it was not retired, and the next thing asked clears it", () => {
		scene((s) => {
			s.click(button("Retire"))
				.click(Locator.inside(question, button("Retire")))
				.expectExact(RetireBot.make({ id: MAX }).pipe(asked))
				.fail(RetireBot, "Not now.")
				.expect(question)
				.toBeAbsent()
				.expect(Locator.text("Not now."))
				.toExist()
				// a chat is started: one at a time, and what that said is gone
				.childEmit(Composer, `new-chat:${MAX}`, send)
				.expectExact(
					StartBotChat.make({ bot: MAX, text: "What is stuck?", main: true }).pipe(asked),
				)
				.keepPending(StartBotChat)
				.expect(Locator.text("Not now."))
				.toBeAbsent()
				// a second send while it starts starts nothing more: still the one
				.childEmit(Composer, `new-chat:${MAX}`, send)
				.expectExact(
					StartBotChat.make({ bot: MAX, text: "What is stuck?", main: true }).pipe(asked),
				)
				// while it starts, the question about retiring waits
				.click(button("Retire"))
				.expect(question)
				.toBeAbsent()
				// why it did not start is the composer's to say, beside the words it kept
				.fail(StartBotChat, new Refused({ tag: "Unavailable", message: "The host is away." }))
				.click(button("Retire"))
				.expect(question)
				.toExist()
		})
	})
})

/** Max, told what to do, on a workspace whose host runs chats. */
const told = () =>
	world(
		(made) => {
			made.hosted.make(
				{ id: MAX, name: "Max", emoji: "🦊", instructions: "Keep the board tidy." },
				person(BEA, 3),
				null,
			)
			made.hosted.made(MAX, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 4)
		},
		["anthropic/model-1"],
	)

describe("instructions changed and not saved", () => {
	const leave = HtmlLocator.role("dialog", { name: "Leave without saving?" })
	const instructions = HtmlLocator.role("textbox", { name: "Instructions" })
	const message = HtmlLocator.role("textbox", { name: "Message Max" })

	it("ask before a move away, and stay on a no", async () => {
		const { layer } = told()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheBot, {})
			const router = yield* Router.Router
			const before = router.location().url
			yield* page.click(HtmlLocator.role("button", { name: "Change" }))
			yield* page.type(instructions, "Close what is done.")
			// a chat started opens it: a move away, held while the change is not saved
			yield* page.type(message, "What is stuck?")
			yield* page.keydown(message, "Enter")
			yield* page.expect(leave).toExist()
			assert.strictEqual(router.location().url, before)
			yield* page.click(Locator.inside(leave, HtmlLocator.role("button", { name: "Keep editing" })))
			yield* page.expect(leave).toBeAbsent()
			yield* page.expect(instructions).toHaveValue("Close what is done.")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("let a move go on a yes, and hold none once saved or opened unchanged", async () => {
		const { layer } = told()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheBot, {})
			const router = yield* Router.Router
			// opened and unchanged: nothing is held
			yield* page.click(HtmlLocator.role("button", { name: "Change" }))
			yield* page.type(message, "What is stuck?")
			yield* page.keydown(message, "Enter")
			yield* page.expect(leave).toBeAbsent()
			assert.match(router.location().url, /^\/bots\/chats\//u)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const second = told()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheBot, {})
			const router = yield* Router.Router
			yield* page.click(HtmlLocator.role("button", { name: "Change" }))
			yield* page.type(instructions, "Close what is done.")
			yield* page.type(message, "What is stuck?")
			yield* page.keydown(message, "Enter")
			yield* page.click(Locator.inside(leave, HtmlLocator.role("button", { name: "Leave" })))
			yield* TestHost.settle
			assert.match(router.location().url, /^\/bots\/chats\//u)
		}).pipe(Effect.scoped, Effect.provide(second.layer), Effect.runPromise)
		const third = told()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheBot, {})
			const router = yield* Router.Router
			yield* page.click(HtmlLocator.role("button", { name: "Change" }))
			yield* page.type(instructions, "Close what is done.")
			yield* page.click(HtmlLocator.role("button", { name: "Save" }))
			yield* page.type(message, "What is stuck?")
			yield* page.keydown(message, "Enter")
			yield* page.expect(leave).toBeAbsent()
			assert.match(router.location().url, /^\/bots\/chats\//u)
		}).pipe(Effect.scoped, Effect.provide(third.layer), Effect.runPromise)
		assert.strictEqual(
			third.board.hosted.of(BEA).find((bot) => bot.id === MAX)?.instructions,
			"Close what is done.",
		)
	})
})

const tagOf = (path: string) => Option.getOrUndefined(AppRoute.parse(path))?._tag

describe("a chat's address", () => {
	it("is a chat's only with an id a chat could have: any other is a page not found", () => {
		assert.strictEqual(tagOf(`/bots/chats/${CHAT}`), "BotChat")
		assert.strictEqual(tagOf("/bots/chats/chat_1"), "NotFound")
		assert.strictEqual(tagOf("/bots/chats/nonsense"), "NotFound")
	})
})

/** Bea's chat with Max as the board answers its start: waiting for its run. */
const STARTED: BotChat = {
	id: CHAT,
	bot: MAX,
	asideOf: null,
	person: BEA,
	title: "What is stuck?",
	run: null,
	failure: null,
	standing: null,
	tokens: 0,
	createdAt: 5,
	updatedAt: 5,
}

describe("words written while a chat starts", () => {
	// SEEN: the box takes the next words at once after Send ("cat e2"), and the move to the new chat
	// dropped them; its box there holds them, and has the caret (BotChatCaret.test.ts)
	it("are kept for the new chat's box before the page moves there, and let go of here", () => {
		const box = `new-chat:${MAX}`
		scene((s) => {
			s.childEmit(Composer, box, send)
				.expectExact(
					StartBotChat.make({ bot: MAX, text: "What is stuck?", main: true }).pipe(asked),
				)
				.keepPending(StartBotChat)
				.childEmit(Composer, box, { _tag: "Drafted", text: "" })
				.childEmit(Composer, box, { _tag: "Drafted", text: "cat e2" })
				.resolve(StartBotChat, STARTED)
				.expectExact(
					KeepDraft.make({ key: `${BEA}:bot-chat:${CHAT}`, text: "cat e2", now: true }).pipe(
						Command.as("carried"),
					),
				)
				.resolve(KeepDraft, Component.noop)
				// let go of under this page's box as the page moves, so they are not here again on coming back
				.expectExact(
					KeepDraft.make({ key: `${BEA}:new-chat:${MAX}`, text: "" }).pipe(Command.asNoop),
					Router.push(AppRoute, AppRoute.BotChat({ params: { id: CHAT } })).pipe(
						Command.as("there"),
					),
				)
				.resolve(KeepDraft, Component.noop)
				.resolve(Router.Push, "navigated")
		})
	})

	it("none written, the page moves at once", () => {
		scene((s) => {
			s.childEmit(Composer, `new-chat:${MAX}`, send)
				.keepPending(StartBotChat)
				.childEmit(Composer, `new-chat:${MAX}`, { _tag: "Drafted", text: "" })
				.resolve(StartBotChat, STARTED)
				.expectExact(
					Router.push(AppRoute, AppRoute.BotChat({ params: { id: CHAT } })).pipe(
						Command.as("there"),
					),
				)
				.resolve(Router.Push, "navigated")
		})
	})
})

describe("arriving on a bot's page", () => {
	// SEEN: the sidebar's "+" opened the page with focus left on the "+": a key typed went nowhere
	it("focuses even on touch when the person explicitly asks to write", async () => {
		const { layer } = told()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheBot, { write: true })
			yield* page.expectMount(
				HtmlLocator.role("textbox", { name: "Message Max" }),
				FocusDraft({ focus: true }),
			)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("puts the caret in the ask box", async () => {
		const { layer } = told()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheBot, {})
			yield* page.expectMount(
				HtmlLocator.role("textbox", { name: "Message Max" }),
				FocusDraft({ focus: true, fine: true }),
			)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("what a bot costs", () => {
	const NOW = Date.now()
	const TASK = `task_${"1".repeat(32)}`
	const section = HtmlLocator.role("region", { name: "What it costs" })
	const field = HtmlLocator.role("textbox", { name: "Monthly limit, in dollars" })
	/** Bea's bot, its limit, and what the agent service said was spent of it. */
	const limited = (limit: number | null, spent: number, unpriced = false) =>
		world(
			(made) => {
				made.hosted.make(
					{ id: MAX, name: "Max", emoji: "orange-blob", instructions: "" },
					person(BEA, 3),
					null,
				)
				made.hosted.made(MAX, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 4)
				if (limit !== null) {
					made.hosted.edit(MAX, { limit }, person(BEA, 5))
					made.botBudgets.kept(
						{ bot: MAX, agent: "host-agent" },
						{ budget: "bdg_1", limit, spent, unpriced },
						NOW,
					)
				}
			},
			["anthropic/model-1"],
		)

	it("says this month's, the tasks' runs among its conversations, and what it can't price", async () => {
		const { board, layer } = limited(null, 0)
		board.tasks.add(
			{
				id: TASK,
				bot: MAX,
				prompt: "What is due?",
				cron: "0 9 * * *",
				timezone: "UTC",
				runsIn: "chat",
			},
			person(BEA, NOW - 2 * 86_400_000),
		)
		const [chat = ""] = board.tasks.due(board.tasks.get(TASK)?.nextAt ?? 0)
		board.costs.keep(chat, [{ turn: 1, micros: 120_000, unpriced: 0, at: NOW }])
		board.hosted.startChat({ id: CHAT, bot: MAX, text: "Hi" }, person(BEA, NOW))
		board.costs.keep(CHAT, [{ turn: 1, micros: 300_000, unpriced: 1, at: NOW }])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ItsSettings, {})
			yield* page
				.expect(
					Locator.inside(
						section,
						Locator.text(
							"This month: at least $0.42, in its conversations and tasks with everyone.",
						),
					),
				)
				.toExist()
			// the task's own row is gone; what its runs spent stays in the month's count
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("takes a monthly limit from its person, and says what is not one", async () => {
		const { board, layer } = limited(null, 0)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ItsSettings, {})
			yield* page
				.expect(Locator.inside(section, Locator.text("Nothing spent yet this month.")))
				.toExist()
			yield* page.type(field, "lots")
			yield* page.click(
				Locator.inside(section, HtmlLocator.role("button", { name: "Save the limit" })),
			)
			yield* page
				.expect(Locator.inside(section, Locator.text("A spending limit is an amount in dollars")))
				.toExist()
			yield* page.type(field, "5")
			yield* page.click(
				Locator.inside(section, HtmlLocator.role("button", { name: "Save the limit" })),
			)
			yield* page
				.expect(Locator.inside(section, Locator.text("The limit is now $5.00 a month.")))
				.toExist()
			assert.deepStrictEqual(board.botBudgets.standing(MAX, NOW), {
				_tag: "Setting",
				limit: 5_000_000,
			})
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("typed as $5, is $5 to the agent service", async () => {
		const { board, layer } = limited(null, 0)
		const sent: Array<unknown> = []
		const service = Layer.succeed(
			HttpClient.HttpClient,
			HttpClient.make((request) =>
				Effect.sync(() => {
					if (request.method === "POST" && request.body._tag === "Uint8Array") {
						sent.push(JSON.parse(new TextDecoder().decode(request.body.body)))
					}
					return HttpClientResponse.fromWeb(request, Response.json({ data: [], next_page: null }))
				}),
			),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ItsSettings, {})
			yield* page.type(field, "$5")
			yield* page.click(
				Locator.inside(section, HtmlLocator.role("button", { name: "Save the limit" })),
			)
			yield* page
				.expect(Locator.inside(section, Locator.text("The limit is now $5.00 a month.")))
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		await Effect.gen(function* () {
			const checkfu = yield* makeCheckfu(
				{ url: "http://host.test", key: Redacted.make("k") },
				service,
			)
			const [clock] = yield* makeBotBudgetClock(Effect.void).pipe(
				Effect.provideService(Board, board),
				Effect.provideService(Host, checkfu),
			)
			yield* clock?.tend(NOW) ?? Effect.void
		}).pipe(Effect.runPromise)
		// the service counts in millionths of a dollar: five of them
		const [budget] = sent
		assert.deepInclude(budget, { metric: "total_spend_micro_usd", window_kind: "monthly" })
		assert.deepInclude(budget, { hard_limit: 5 * 1_000_000 })
	})

	it("at its limit, begins no conversation and says why, the words still in the box", async () => {
		const { board, layer } = limited(5_000_000, 5_000_000)
		const box = HtmlLocator.role("textbox", { name: "Message Max" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheBot, {})
			yield* page.type(box, "What is stuck?")
			yield* page.click(HtmlLocator.role("button", { name: "Send" }))
			yield* page
				.expect(
					Locator.text(
						"Max reached its monthly limit of $5.00. Write to it once you raise the limit on its page",
						{ exact: false },
					),
				)
				.toExist()
			yield* page.expect(box).toHaveValue("What is stuck?")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(board.hosted.chats(MAX, BEA), [])
	})

	it("offers no limit where the agent service holds none, and says so", async () => {
		const { layer } = limited(null, 0)
		const older = HostHookOf.toLayer(
			Effect.succeed(() =>
				Effect.succeed({
					state: "off" as const,
					registeredAt: null,
					heardAt: null,
					lacks: [],
					machines: null,
					budgets: false,
					efforts: null,
				}),
			),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ItsSettings, {})
			yield* page
				.expect(
					Locator.inside(
						section,
						Locator.text("This agent service can't hold a bot to a monthly limit"),
					),
				)
				.toExist()
			yield* page.expect(field).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide([layer, older]), Effect.runPromise)
	})

	it("at its limit says why it stopped, and is raised to more than it has spent", async () => {
		const { board, layer } = limited(5_000_000, 5_100_000)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ItsSettings, {})
			yield* page
				.expect(
					Locator.inside(
						section,
						Locator.text(
							"It stopped: it reached its monthly limit of $5.00. Nothing it did is lost.",
						),
					),
				)
				.toExist()
			const raise = HtmlLocator.role("button", { name: "Raise the limit" })
			yield* page.type(field, "5.05")
			yield* page.click(raise)
			yield* page
				.expect(Locator.inside(section, Locator.text("the limit has to be more than that")))
				.toExist()
			yield* page.type(field, "10")
			yield* page.click(raise)
			yield* page
				.expect(Locator.inside(section, Locator.text("The limit is now $10.00 a month.")))
				.toExist()
			assert.deepStrictEqual(
				board.botBudgets.untold(NOW, 9).map((each) => each.limit),
				[10_000_000],
			)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("stopped by a request with no price says so, and only a higher limit lets it go on", async () => {
		const { board, layer } = limited(5_000_000, 10, true)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ItsSettings, {})
			yield* page
				.expect(
					Locator.inside(
						section,
						Locator.text(
							"It stopped: a request had no price, so its monthly limit of $5.00 can't be checked. Nothing it did is lost.",
						),
					),
				)
				.toExist()
			const raise = HtmlLocator.role("button", { name: "Raise the limit" })
			yield* page.type(field, "5")
			yield* page.click(raise)
			yield* page
				.expect(
					Locator.inside(
						section,
						Locator.text("It goes on once the limit is more than $5.00, or removed."),
					),
				)
				.toExist()
			yield* page.type(field, "6")
			yield* page.click(raise)
			yield* page
				.expect(Locator.inside(section, Locator.text("The limit is now $6.00 a month.")))
				.toExist()
			assert.deepStrictEqual(
				board.botBudgets.untold(NOW, 9).map((each) => each.limit),
				[6_000_000],
			)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("near its limit says how much of it is spent, and it can be removed", async () => {
		const { board, layer } = limited(5_000_000, 4_200_000)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ItsSettings, {})
			yield* page
				.expect(
					Locator.inside(section, Locator.text("$4.20 of its monthly limit of $5.00 is spent.")),
				)
				.toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Remove the limit" }))
			yield* page.expect(Locator.inside(section, Locator.text("The limit is removed."))).toExist()
			assert.strictEqual(board.botBudgets.unwanted(9).length, 1)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
