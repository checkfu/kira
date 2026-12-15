import type { BotChat, HostedBot } from "@kira/board/HostedBots"
import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { BotsNeedYou } from "../src/bots/NeedYou.ts"
import {
	botGroups,
	botsListed,
	BotsSidebar,
	SESSIONS_SHOWN,
	sessionStanding,
} from "../src/bots/Sidebar.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

const MAX = `agent_${"d".repeat(32)}`
const OWL = `agent_${"e".repeat(32)}`
const FIRST = `chat_${"1".repeat(32)}`
const SECOND = `chat_${"2".repeat(32)}`

const sidebarAt = (at: {
	readonly bot: string | null
	readonly chat: string | null
	readonly page: "new" | "changes" | "refused" | "connected" | "connections" | null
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

/** Bea's two bots: Max with two sessions, the newer one with its run and at work; Owl with none. */
const twoBots = () =>
	world((made) => {
		made.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, person(BEA, 3), null)
		made.hosted.made(MAX, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 4)
		made.hosted.make({ id: OWL, name: "Owl", emoji: "🦉", instructions: "" }, person(BEA, 5), null)
		made.hosted.made(OWL, { agent: "host-owl", vault: "host-vault", keyDigest: "d2" }, 6)
		made.hosted.startChat({ id: FIRST, bot: MAX, text: "What is stuck?" }, person(BEA, 7))
		made.hosted.startChat({ id: SECOND, bot: MAX, text: "Plan my week" }, person(BEA, 8))
	})

describe("the Bots sidebar", () => {
	it("lists your bots, each a link to its page saying what it last did, and no chats under them", async () => {
		const { layer } = twoBots()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(sidebarAt({ bot: null, chat: null, page: "new" }), {})
			const max = HtmlLocator.role("link", { name: /^Max/u })
			yield* page.expect(max).toHaveAttribute("href", `/bots/yours/${MAX}`)
			// its newest session waits for its run
			yield* page.expect(max).toHaveText(/Working/u)
			const owl = HtmlLocator.role("link", { name: /^Owl/u })
			yield* page.expect(owl).toHaveText(/No chats yet/u)
			yield* page.expect(owl).toHaveAttribute("href", `/bots/yours/${OWL}`)
			// the sidebar lists bots, not chats: no "+", no session rows
			yield* page.expect(HtmlLocator.role("link", { name: "New chat with Owl" })).toHaveCount(0)
			yield* page.expect(HtmlLocator.role("list", { name: "Chats with Max" })).toHaveCount(0)
			yield* page
				.expect(HtmlLocator.role("link", { name: "Your bots" }))
				.toHaveAttribute("aria-current", "page")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("opens a bot on its conversation once there is one, and marks its row while that chat is open", async () => {
		const { layer } = world((made) => {
			made.hosted.make(
				{ id: MAX, name: "Max", emoji: "🦊", instructions: "" },
				person(BEA, 3),
				null,
			)
			made.hosted.made(MAX, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 4)
			// an earlier chat, and the conversation
			made.hosted.startChat({ id: FIRST, bot: MAX, text: "What is stuck?" }, person(BEA, 7))
			made.hosted.startChat({ id: SECOND, bot: MAX, text: "Hello", main: true }, person(BEA, 8))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(sidebarAt({ bot: null, chat: SECOND, page: null }), {})
			const max = HtmlLocator.role("link", { name: /^Max/u })
			yield* page.expect(max).toHaveAttribute("href", `/bots/chats/${SECOND}`)
			yield* page.expect(max).toHaveAttribute("aria-current", "page")
			// chats are not listed under a bot, however many it has
			yield* page.expect(HtmlLocator.role("list", { name: "Chats with Max" })).toHaveCount(0)
			yield* page.expect(HtmlLocator.role("link", { name: /What is stuck\?/u })).toHaveCount(0)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		// with an earlier chat open, and no conversation: the row goes to the bot's page
		const before = twoBots()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(sidebarAt({ bot: null, chat: FIRST, page: null }), {})
			const max = HtmlLocator.role("link", { name: /^Max/u })
			yield* page.expect(max).toHaveAttribute("href", `/bots/yours/${MAX}`)
		}).pipe(Effect.scoped, Effect.provide(before.layer), Effect.runPromise)
	})

	it("marks the bot whose own page is open, and holds only rows when there are no bots", async () => {
		const { layer } = twoBots()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(sidebarAt({ bot: OWL, chat: null, page: null }), {})
			yield* page
				.expect(HtmlLocator.role("link", { name: /^Owl/u }))
				.toHaveAttribute("aria-current", "page")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const none = world()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(sidebarAt({ bot: null, chat: null, page: "new" }), {})
			yield* page.expect(HtmlLocator.role("link", { name: "Your bots" })).toExist()
			// a sidebar holds rows, not sentences: Your bots says there are none
			yield* page
				.expect(Locator.text("No bots that live in Kira yet", { exact: false }))
				.toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(none.layer), Effect.runPromise)
	})
})

const BOT: HostedBot = {
	id: MAX,
	name: "Max",
	emoji: "🦊",
	instructions: "",
	model: null,
	owner: BEA,
	state: "ready",
	failure: null,
	behind: false,
	createdAt: 1,
	mayWrite: true,
	paused: false,
	offered: false,
	shared: false,
	remadeAt: null,
	skills: [],
	purpose: "",
	draft: null,
}
const chat = (title: string, over: Partial<BotChat> = {}): BotChat => ({
	id: `chat_${title}`,
	bot: MAX,
	person: BEA,
	title,
	run: "sess_1",
	failure: null,
	tokens: 0,
	standing: "idle",
	createdAt: 1,
	updatedAt: 1,
	...over,
})
const wordsOf = (over: Partial<BotChat>) => sessionStanding(chat("a", over))?.words ?? null

const says = (b: HostedBot, chats: ReadonlyArray<BotChat>) => {
	const [row] = botsListed([b], chats)
	return [row?.preview, row?.tone]
}

describe("the Bots sidebar, with a bot a teammate shares", () => {
	it("lists it under Shared with you, named as whose it is, apart from your own", async () => {
		const ADA = "ada@example.com"
		const { layer } = world((made) => {
			made.people.invite(ADA, person(BEA, 2))
			made.people.join(ADA, "Ada", person(ADA, 2))
			made.hosted.make(
				{ id: OWL, name: "Owl", emoji: "🦉", instructions: "" },
				person(ADA, 3),
				null,
			)
			made.hosted.made(OWL, { agent: "host-owl", vault: "host-vault", keyDigest: "d2" }, 4)
			made.hosted.edit(OWL, { shared: true }, person(ADA, 5))
			// and one Ada keeps to herself, which Bea never sees
			made.hosted.make(
				{ id: MAX, name: "Max", emoji: "🦊", instructions: "" },
				person(ADA, 6),
				null,
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(sidebarAt({ bot: null, chat: null, page: null }), {})
			yield* page.expect(Locator.text("Shared with you")).toExist()
			yield* page.expect(HtmlLocator.role("list", { name: "Shared with you" })).toHaveCount(1)
			const owl = HtmlLocator.role("link", { name: /^Ada's Owl/u })
			yield* page.expect(owl).toHaveAttribute("href", `/bots/yours/${OWL}`)
			yield* page.expect(owl).toHaveText(/Ada's Owl.*No chats yet/u)
			yield* page.expect(HtmlLocator.role("link", { name: /^Max/u })).toHaveCount(0)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
	// SEEN in a browser: Bea's own Rex and Ada's shared Rex each had a "+" named "New chat with Rex"
	it("names a shared bot's row by whose it is, apart from your own of the same name", async () => {
		const ADA = "ada@example.com"
		const MINE = `agent_${"f".repeat(32)}`
		const { layer } = world((made) => {
			made.people.invite(ADA, person(BEA, 2))
			made.people.join(ADA, "Ada", person(ADA, 2))
			made.hosted.make(
				{ id: OWL, name: "Owl", emoji: "🦉", instructions: "" },
				person(ADA, 3),
				null,
			)
			made.hosted.made(OWL, { agent: "host-owl", vault: "host-vault", keyDigest: "d2" }, 4)
			made.hosted.edit(OWL, { shared: true }, person(ADA, 5))
			made.hosted.make(
				{ id: MINE, name: "Owl", emoji: "🦉", instructions: "" },
				person(BEA, 6),
				null,
			)
			made.hosted.made(MINE, { agent: "host-mine", vault: "host-vault", keyDigest: "d3" }, 7)
			// Bea's conversation with Ada's: its row opens it
			made.hosted.startChat({ id: FIRST, bot: OWL, text: "Hello", main: true }, person(BEA, 8))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(sidebarAt({ bot: null, chat: null, page: null }), {})
			const mine = HtmlLocator.role("link", { name: /^Owl/u })
			const hers = HtmlLocator.role("link", { name: /^Ada's Owl/u })
			yield* page.expect(mine).toHaveCount(1)
			yield* page.expect(mine).toHaveAttribute("href", `/bots/yours/${MINE}`)
			yield* page.expect(hers).toHaveCount(1)
			yield* page.expect(hers).toHaveAttribute("href", `/bots/chats/${FIRST}`)
			// no chat controls under any row
			yield* page.expect(HtmlLocator.role("link", { name: /^New chat with/u })).toHaveCount(0)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("what a bot's row says", () => {
	const bot = BOT
	it("says first what needs its person, then what it is doing, then what it last did", () => {
		assert.deepStrictEqual(says(bot, []), ["No chats yet", "plain"])
		assert.deepStrictEqual(says(bot, [chat("Newest"), chat("Older")]), ["Newest", "plain"])
		assert.deepStrictEqual(says(bot, [chat("a", { standing: "working" })]), ["Working", "plain"])
		assert.deepStrictEqual(
			says(bot, [chat("a", { standing: "working" }), chat("b", { standing: "waiting" })]),
			["Needs you", "needs"],
		)
		assert.deepStrictEqual(says({ ...bot, paused: true }, [chat("a")]), ["Paused", "plain"])
		assert.deepStrictEqual(
			says({ ...bot, state: "failed" }, [chat("a", { standing: "waiting" })]),
			["Needs a look", "bad"],
		)
	})

	it("lets only the sessions its list shows speak for it", () => {
		const resting = Array.from({ length: SESSIONS_SHOWN }, (_, i) => chat(`rest ${i}`))
		assert.deepStrictEqual(says(bot, [...resting, chat("old", { standing: "working" })]), [
			"rest 0",
			"plain",
		])
	})

	it("reads a session's standing: starting, didn't start, working, needs you, or at rest", () => {
		assert.strictEqual(wordsOf({ run: null, standing: null }), "Starting")
		assert.strictEqual(wordsOf({ run: null, failure: "The host answered 500" }), "Didn't start")
		assert.strictEqual(wordsOf({ standing: "working" }), "Working")
		assert.strictEqual(wordsOf({ standing: "waiting" }), "Needs you")
		assert.strictEqual(wordsOf({ standing: "idle" }), null)
		assert.strictEqual(wordsOf({ standing: null }), null)
	})
})

describe("the Bots sidebar's groups", () => {
	const running = (
		made: ReturnType<typeof twoBots>["board"],
		id: string,
		standing: "working" | "waiting",
	) => {
		made.hosted.attach(id, `run_${id}`, 9)
		made.hosted.stood(id, standing, 10)
	}
	it("puts a bot that waits on its person on top, with the session that waits, and counts it on the rail", async () => {
		const { board, layer } = world((made) => {
			made.hosted.make(
				{ id: OWL, name: "Owl", emoji: "🦉", instructions: "" },
				person(BEA, 3),
				null,
			)
			made.hosted.made(OWL, { agent: "host-owl", vault: "v", keyDigest: "d2" }, 4)
			made.hosted.make(
				{ id: MAX, name: "Max", emoji: "🦊", instructions: "" },
				person(BEA, 5),
				null,
			)
			made.hosted.made(MAX, { agent: "host-agent", vault: "v", keyDigest: "d1" }, 6)
			made.hosted.startChat({ id: FIRST, bot: MAX, text: "Hello", main: true }, person(BEA, 7))
			made.hosted.startChat({ id: SECOND, bot: MAX, text: "Morning check" }, person(BEA, 8))
		})
		board.hosted.attach(FIRST, "run_1", 9)
		board.hosted.stood(FIRST, "idle", 10)
		running(board, SECOND, "waiting")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(sidebarAt({ bot: null, chat: null, page: "new" }), {})
			const needs = HtmlLocator.role("list", { name: "Needs you" })
			// the row still opens the conversation; what waits is under it
			yield* page
				.expect(Locator.inside(needs, HtmlLocator.role("link", { name: /^Max/u })))
				.toHaveAttribute("href", `/bots/chats/${FIRST}`)
			yield* page
				.expect(Locator.inside(needs, HtmlLocator.role("link", { name: "Morning check" })))
				.toHaveAttribute("href", `/bots/chats/${SECOND}`)
			yield* page
				.expect(
					Locator.inside(
						HtmlLocator.role("list", { name: "Idle" }),
						HtmlLocator.role("link", { name: /^Owl/u }),
					),
				)
				.toExist()
			yield* page.expect(HtmlLocator.role("link", { name: /^Max/u })).toHaveCount(1)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const Rail = Html.component({
			name: "TheRail",
			model: Schema.Struct({}),
			message: StageMessage,
		}).make({
			init: () => ({}),
			update: ($) => $.model,
			view: (h) => h.div.children(BotsNeedYou(h, { key: "count", props: { open: null } })),
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Rail, {})
			yield* page.expect(Locator.text("1", { exact: true })).toExist()
			board.hosted.stood(SECOND, "idle", 11)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Rail, {})
			yield* page.expect(Locator.text("1", { exact: true })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("names no group while every bot rests, and puts each bot in one", () => {
		const named = (title: string, standing: BotChat["standing"]) => ({
			title,
			listed: botsListed([BOT], [chat(title, { standing })])[0] ?? assert.fail("no bot"),
		})
		const names = (groups: ReturnType<typeof botGroups>) =>
			groups.map(({ name, bots }) => [name, bots.map((each) => each.title)])
		assert.deepStrictEqual(names(botGroups([named("a", "idle")], [])), [[null, ["a"]]])
		assert.deepStrictEqual(
			names(
				botGroups(
					[named("a", "idle"), named("b", "working"), named("c", "waiting")],
					[named("d", "waiting"), named("e", "idle")],
				),
			),
			[
				["Needs you", ["c", "d"]],
				["Working", ["b"]],
				["Idle", ["a"]],
				["Shared with you", ["e"]],
			],
		)
	})
})

describe("the Bots sidebar's Operator group", () => {
	const operator = HtmlLocator.role("button", { name: "Operator" })
	const refused = HtmlLocator.role("link", { name: "Refused" })

	it("reads a sidebar an earlier build kept, with no Operator in it, as never pressed", () => {
		assert.isNull(Schema.decodeSync(BotsSidebar.model)({}).operator)
	})

	it("is folded at the foot until pressed, with Refused inside", async () => {
		const { layer } = twoBots()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(sidebarAt({ bot: null, chat: null, page: "new" }), {})
			yield* page.expect(operator).toHaveAttribute("aria-expanded", "false")
			yield* page.expect(refused).toBeAbsent()
			yield* page.click(operator)
			yield* page.expect(operator).toHaveAttribute("aria-expanded", "true")
			yield* page.expect(refused).toHaveAttribute("href", "/bots/refused")
			yield* page.click(operator)
			yield* page.expect(refused).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("is open while Refused is the page open", async () => {
		const { layer } = twoBots()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(sidebarAt({ bot: null, chat: null, page: "refused" }), {})
			yield* page.expect(operator).toHaveAttribute("aria-expanded", "true")
			yield* page.expect(refused).toHaveAttribute("aria-current", "page")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
