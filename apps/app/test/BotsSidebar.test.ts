import { person } from "@kira/board/Values"
import type { BotChat, HostedBot } from "@kira/board/HostedBots"
import type { Board } from "@kira/board/Board"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { botsListed, BotsSidebar, sessionStanding, SESSIONS_SHOWN } from "../src/bots/Sidebar.ts"
import { DialogFrame } from "../src/ui/uicontext/components/Dialog.ts"
import { MakeGroup } from "../src/bots/GroupCalls.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// The Bots sidebar: one list of the person's conversations — a bot's, or several bots' — newest
// first. A bot with no conversation yet is not listed; the landing opens one. Over the list, a way
// to begin one: a bot to talk to, or two or more of theirs together.

const MAX = `agent_${"d".repeat(32)}`
const OWL = `agent_${"e".repeat(32)}`
const MAIN = `chat_${"1".repeat(32)}`
const GROUP = "group_planning1"

const sidebarAt = (at: {
	readonly bot: string | null
	readonly chat: string | null
	readonly group: string | null
	readonly page: "new" | "connections" | null
}) =>
	Html.component({
		name: "TheBotsSidebar",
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
						view: () => BotsSidebar(h, { key: "sidebar", props: at }),
					}),
			}),
	})

/** Makes the group as the server would, so the picker's press lands in a group on the board. */
const makesGroups = (board: Board) =>
	MakeGroup.toLayer(
		Effect.succeed(({ title, bots, lead }) =>
			Effect.succeed(
				board.botGroups.create(
					{ id: "group_made0001", title, bots, lead: bots.includes(lead) ? lead : bots[0]! },
					person(BEA, 20),
					"k-made",
				).id,
			),
		),
	)

describe("the Bots sidebar's conversations", () => {
	it("lists the person's conversations newest first, a bot's and several bots' alike", async () => {
		const { board, layer } = world((made) => {
			made.hosted.make(
				{ id: MAX, name: "Max", emoji: "🦊", instructions: "" },
				person(BEA, 2),
				null,
			)
			made.hosted.startChat({ id: MAIN, bot: MAX, text: "Hello", main: true }, person(BEA, 5))
			made.hosted.make(
				{ id: OWL, name: "Owl", emoji: "🦉", instructions: "" },
				person(BEA, 6),
				null,
			)
		})
		board.botGroups.create(
			{ id: GROUP, title: "Planning", bots: [MAX, OWL], lead: MAX },
			person(BEA, 9),
			"k-g1",
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(
				sidebarAt({ bot: null, chat: null, group: null, page: null }),
				{},
			)
			// the group is newer than the chat: it stands first
			yield* page
				.expect(HtmlLocator.role("link", { name: /^Planning/u }))
				.toHaveAttribute("href", `/bots/groups/${GROUP}`)
			yield* page
				.expect(HtmlLocator.role("link", { name: /^Max/u }))
				.toHaveAttribute("href", `/bots/chats/${MAIN}`)
			// a bot of theirs with no conversation yet is still a way in: its row opens its page
			yield* page
				.expect(HtmlLocator.role("link", { name: /No chats yet/u }))
				.toHaveAttribute("href", `/bots/yours/${OWL}`)
			// no page here says Group: the word is the conversations'
			yield* page.expect(HtmlLocator.role("link", { name: "Groups" })).toHaveCount(0)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// KIR-1021: with no bot to talk to, nothing offers a conversation; it says where a bot is made
	it("with no bot at all, offers no new conversation and says where to make a bot", async () => {
		const { layer } = world((made) => {
			made.people.join(BEA, "Bea", person(BEA, 1))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(
				sidebarAt({ bot: null, chat: null, group: null, page: null }),
				{},
			)
			yield* page.expect(Locator.text("No bots yet. Make one in Your bots.")).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "New conversation" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// KIR-1015: the list is drawn in outline while it is read, not left a bare column
	it("draws rows in outline while its reads are on their way, and says nothing of none until they are in", () => {
		Effect.runSync(
			Effect.scoped(
				Effect.map(
					HtmlScene.make(BotsSidebar, { bot: null, chat: null, group: null, page: null }),
					(s) =>
						s
							.expectMount(DialogFrame({}))
							.keepPending("bots")
							.keepPending("shared")
							.keepPending("pins")
							.keepPending("chats")
							.keepPending("people")
							.keepPending("muted")
							.keepPending("places")
							.keepPending("groups")
							.expect(Locator.text("Reading your conversations", { exact: false }))
							.toExist()
							.expect(Locator.text("No bots yet. Make one in Your bots."))
							.toBeAbsent(),
				),
			),
		)
	})

	it("marks the conversation that is open, by its chat or by its group", async () => {
		const { board, layer } = world((made) => {
			made.hosted.make(
				{ id: MAX, name: "Max", emoji: "🦊", instructions: "" },
				person(BEA, 2),
				null,
			)
			made.hosted.make(
				{ id: OWL, name: "Owl", emoji: "🦉", instructions: "" },
				person(BEA, 3),
				null,
			)
			made.hosted.startChat({ id: MAIN, bot: MAX, text: "Hello", main: true }, person(BEA, 5))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(
				sidebarAt({ bot: null, chat: MAIN, group: null, page: null }),
				{},
			)
			yield* page
				.expect(HtmlLocator.role("link", { name: /^Max/u }))
				.toHaveAttribute("aria-current", "page")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		board.botGroups.create(
			{ id: GROUP, title: "Planning", bots: [MAX, OWL], lead: MAX },
			person(BEA, 9),
			"k-g1",
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(
				sidebarAt({ bot: null, chat: null, group: GROUP, page: null }),
				{},
			)
			yield* page
				.expect(HtmlLocator.role("link", { name: /^Planning/u }))
				.toHaveAttribute("aria-current", "page")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("the Bots sidebar's new conversation", () => {
	it("opens a chat with one bot, and makes a group of two or more", async () => {
		const { board, layer } = world((made) => {
			made.hosted.make(
				{ id: MAX, name: "Max", emoji: "🦊", instructions: "" },
				person(BEA, 2),
				null,
			)
			made.hosted.startChat({ id: MAIN, bot: MAX, text: "Hello", main: true }, person(BEA, 5))
			made.hosted.make(
				{ id: OWL, name: "Owl", emoji: "🦉", instructions: "" },
				person(BEA, 6),
				null,
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(
				sidebarAt({ bot: null, chat: null, group: null, page: null }),
				{},
			)
			yield* page.click(HtmlLocator.role("button", { name: "New conversation" }))
			yield* page.click(HtmlLocator.role("checkbox", { name: "Max" }))
			// one bot: no name asked, and the press opens the conversation
			yield* page.expect(HtmlLocator.role("textbox", { name: "Name" })).toBeAbsent()
			yield* page.expect(HtmlLocator.role("button", { name: "Open chat" })).toExist()
			// two bots: a name is asked for, and the press makes the group
			yield* page.click(HtmlLocator.role("checkbox", { name: "Owl" }))
			const name = HtmlLocator.role("textbox", { name: "Name" })
			yield* page.expect(name).toExist()
			yield* page.type(name, "Planning")
			yield* page.expect(HtmlLocator.role("button", { name: "Begin together" })).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Begin together" }))
		}).pipe(Effect.scoped, Effect.provide([layer, makesGroups(board)]), Effect.runPromise)
		// the group is made, of the bots chosen, and listed
		const madeGroups = board.botGroups.list(person(BEA, 20))
		assert.deepStrictEqual(
			madeGroups.map((group) => group.members.map((member) => member.name)),
			[["Max", "Owl"]],
		)
	})
})

describe("the new conversation picker and a teammate's shared bot", () => {
	const ADA = "ada@example.com"
	const SAM = `agent_${"f".repeat(32)}`
	const seeded = () =>
		world((made) => {
			made.people.invite(ADA, person(BEA, 1))
			made.people.join(ADA, "Ada", person(ADA, 1))
			made.hosted.make(
				{ id: MAX, name: "Max", emoji: "🦊", instructions: "" },
				person(BEA, 2),
				null,
			)
			made.hosted.make(
				{ id: SAM, name: "Sam", emoji: "🦉", instructions: "" },
				person(ADA, 3),
				null,
			)
			made.hosted.made(SAM, { agent: "host-sam", vault: "v", keyDigest: "k" }, 4)
			made.hosted.edit(SAM, { shared: true }, person(ADA, 5))
		})

	it("offers a teammate's shared bot for a conversation of its own, and says why not beside others", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(
				sidebarAt({ bot: null, chat: null, group: null, page: null }),
				{},
			)
			yield* page.click(HtmlLocator.role("button", { name: "New conversation" }))
			const sam = HtmlLocator.role("checkbox", { name: /^Sam/u })
			const max = HtmlLocator.role("checkbox", { name: "Max" })
			yield* page.expect(sam).toExist()
			yield* page
				.expect(Locator.text("A teammate's bot can only be talked to on its own", { exact: false }))
				.toExist()
			// chosen, it is the only one: yours cannot join it, and it opens a chat
			yield* page.click(sam)
			yield* page.expect(max).toBeDisabled()
			yield* page.expect(HtmlLocator.role("button", { name: "Open chat" })).toExist()
			// put down again, yours can be chosen together, and the shared one cannot join them
			yield* page.click(sam)
			yield* page.click(max)
			yield* page.expect(sam).toBeDisabled()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("what a conversation's row says", () => {
	const BOT: HostedBot = {
		id: MAX,
		name: "Max",
		emoji: "🦊",
		instructions: "",
		model: null,
		owner: BEA,
		mayWrite: true,
		state: "ready",
		offered: false,
		failure: null,
		behind: false,
		createdAt: 1,
		paused: false,
		shared: false,
		people: [],
		remadeAt: null,
		purpose: "",
		draft: null,
		effort: null,
		mode: "free",
		toolsOff: [],
		sites: [],
		pictures: false,
		mayManage: false,
		engine: null,
		machineFolders: [],
		backups: [],
		skills: [],
	}
	const chat = (title: string, over: Partial<BotChat> = {}): BotChat => ({
		id: `chat_${title}`,
		bot: MAX,
		asideOf: null,
		person: BEA,
		title,
		createdAt: 1,
		updatedAt: 2,
		main: false,
		run: "run_1",
		failure: null,
		standing: null,
		unreadAt: null,
		tokens: 0,
		...over,
	})

	it("says first what needs its person, then what it is doing, then what it last did", () => {
		const [listed] = botsListed([BOT], [])
		assert.strictEqual(listed?.preview, "No chats yet")
		const [working] = botsListed([BOT], [chat("a", { run: "r1", standing: "working" })])
		assert.strictEqual(working?.preview, "Working")
		const [waiting] = botsListed([BOT], [chat("a", { run: "r1", standing: "waiting" })])
		assert.strictEqual(waiting?.tone, "needs")
		const [failed] = botsListed([{ ...BOT, state: "failed" }], [chat("a")])
		assert.strictEqual(failed?.tone, "bad")
	})

	it("lets only the conversations its list shows speak for it", () => {
		const resting = Array.from({ length: SESSIONS_SHOWN }, (_, i) => chat(`rest ${i}`))
		// the working one, inside the list, is what the row says
		assert.strictEqual(
			botsListed([BOT], [chat("old", { standing: "working" }), ...resting])[0]?.preview,
			"Working",
		)
		// past the list, the newest of those listed speaks instead
		assert.strictEqual(
			botsListed([BOT], [...resting, chat("old", { standing: "working" })])[0]?.preview,
			"rest 0",
		)
		// but for one that waits for its person, which speaks from wherever it is
		assert.strictEqual(
			botsListed([BOT], [...resting, chat("old", { standing: "waiting" })])[0]?.preview,
			"Needs you",
		)
	})
	it("reads a conversation's standing: starting, didn't start, working, needs you, or at rest", () => {
		const wordsOf = (over: Partial<BotChat>) => sessionStanding(chat("a", over))?.words ?? null
		assert.strictEqual(wordsOf({ run: null, standing: null }), "Starting")
		assert.strictEqual(wordsOf({ failure: "The host answered 500" }), "Didn't start")
		assert.strictEqual(wordsOf({ standing: "working" }), "Working")
		assert.strictEqual(wordsOf({ standing: "waiting" }), "Needs you")
		assert.strictEqual(wordsOf({ standing: "idle", needs: "answer" }), "Needs you")
		assert.strictEqual(wordsOf({ standing: "idle", needs: "yes" }), "Needs you")
		assert.strictEqual(wordsOf({ standing: "idle" }), null)
		assert.strictEqual(wordsOf({ standing: null }), null)
	})
})
