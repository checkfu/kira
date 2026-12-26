import type { BotChat } from "@kira/board/HostedBots"
import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Command, Component } from "effect/ui"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { BotsNeedYou, BotsNeedYouMessage } from "../src/bots/NeedYou.ts"
import { BotsSidebar } from "../src/bots/Sidebar.ts"
import { ShowBrowserNotice } from "../src/Kira.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { FollowLink } from "../src/ui/uicontext/components/app/FollowLink.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// What a bot said that its person has not read, the bell that mutes it, and the browser notice
// when it waits for them (KIR-466).

const MAX = `agent_${"d".repeat(32)}`
const TALK = `chat_${"1".repeat(32)}`
const TASK = `chat_${"2".repeat(32)}`

/** The sidebar, and the main navigation's count with a chat open or none. */
const stage = (open: string | null, group: string | null = null) =>
	Html.component({
		name: "TheBotsStage",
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
							h.div.children(
								BotsSidebar(h, {
									key: "sidebar",
									props: { bot: null, chat: open, group, page: null },
								}),
								BotsNeedYou(h, { key: "count", props: { open, group } }),
							),
					}),
			}),
	})

/** Bea's bot Max: their conversation, and a chat a task of its began, both at work. */
const max = () => {
	const made = world((board) => {
		board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, person(BEA, 3), null)
		board.hosted.made(MAX, { agent: "host-agent", vault: "v", keyDigest: "d1" }, 4)
		board.hosted.startChat({ id: TALK, bot: MAX, text: "Hello", main: true }, person(BEA, 5))
		board.hosted.startChat({ id: TASK, bot: MAX, text: "Morning check" }, person(BEA, 6))
	})
	made.board.hosted.attach(TALK, "run_1", 7)
	made.board.hosted.attach(TASK, "run_2", 8)
	return made
}
const dot = HtmlLocator.role("img", { name: "Unread" })
const railDot = Locator.attr("data-dot", "bots")

const OWL = `agent_${"e".repeat(32)}`
const PLAN = "group_planning1"

/** Max and Owl in a conversation of their own, where Max has begun answering. */
const planning = () => {
	const made = world((board) => {
		board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, person(BEA, 3), null)
		board.hosted.made(MAX, { agent: "host-agent", vault: "v", keyDigest: "d1" }, 4)
		board.hosted.make({ id: OWL, name: "Owl", emoji: "🦉", instructions: "" }, person(BEA, 5), null)
		board.hosted.made(OWL, { agent: "host-agent", vault: "v", keyDigest: "d2" }, 6)
		board.botGroups.create(
			{ id: PLAN, title: "Planning", bots: [MAX, OWL], lead: MAX },
			person(BEA, 7),
			"k-plan",
		)
	})
	made.board.botGroups.say(PLAN, "Plan the week", person(BEA, 10))
	const lane = made.board.botGroups.get(PLAN)?.members[0]?.chat ?? ""
	made.board.hosted.attach(lane, "run_lane", 11)
	return { ...made, lane }
}

describe("what a bot said that its person has not read", () => {
	it("is a dot on its row, gone once its conversation is open", async () => {
		const { board, layer } = max()
		board.hosted.stood(TALK, "idle", 20)
		board.hosted.seen(TASK, 1, person(BEA, 9))
		await Effect.gen(function* () {
			// its other chat is still at work; the conversation's answer is what is unread
			const page = yield* HtmlPlay.make(stage(null), {})
			yield* page.expect(dot).toHaveCount(1)
			yield* page.expect(HtmlLocator.role("link", { name: /^Hello/u })).toHaveCount(0)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage(TALK), {})
			yield* page.expect(dot).toHaveCount(0)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.isNull(board.hosted.chatsOf(BEA).find((chat) => chat.id === TALK)?.unreadAt ?? null)
	})

	// SEEN: a watch answered while its person was in Docs, and nothing outside Bots said so
	it("is a dot on the rail's Bots, unless its person muted the bot", async () => {
		const { board, layer } = max()
		const shows = (count: number) =>
			Effect.gen(function* () {
				const page = yield* HtmlPlay.make(stage(null), {})
				yield* page.expect(HtmlLocator.role("link", { name: /^Max/u })).toExist()
				yield* page.expect(railDot).toHaveCount(count)
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		await shows(0)
		board.hosted.stood(TALK, "idle", 20)
		await shows(1)
		board.hosted.mute(MAX, true, person(BEA, 21))
		await shows(0)
	})

	it("is a way in under the row when it is in another chat than the row opens", async () => {
		const { board, layer } = max()
		board.hosted.stood(TALK, "idle", 20)
		board.hosted.seen(TALK, 20, person(BEA, 21))
		board.hosted.stood(TASK, "idle", 22)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage(null), {})
			yield* page.expect(dot).toHaveCount(1)
			yield* page
				.expect(
					Locator.inside(
						HtmlLocator.role("listitem"),
						HtmlLocator.role("link", { name: "Morning check" }),
					),
				)
				.toHaveAttribute("href", `/bots/chats/${TASK}`)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("what a conversation of several bots said that its person has not read", () => {
	it("is a dot on its row once a member has answered, and not while it is at work", async () => {
		const { board, layer, lane } = planning()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage(null), {})
			yield* page.expect(HtmlLocator.role("link", { name: /^Planning/u })).toExist()
			yield* page.expect(dot).toHaveCount(0)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		board.hosted.stood(lane, "idle", 20)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage(null), {})
			yield* page.expect(dot).toHaveCount(1)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// KIR-809: a conversation of several bots says what was last said in it, not only its bots' names
	it("says on its row what its person last said in it, once no bot is answering", async () => {
		const { board, layer, lane } = planning()
		board.hosted.stood(lane, "idle", 20)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage(null), {})
			yield* page
				.expect(HtmlLocator.role("link", { name: /^Planning/u }))
				.toHaveText(/You: Plan the week/u)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("is read once the conversation is open and showing: the dot goes", async () => {
		const { board, layer, lane } = planning()
		board.hosted.stood(lane, "idle", 20)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage(null, PLAN), {})
			yield* page.expect(dot).toHaveCount(0)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.isNull(board.hosted.chat(lane)?.unreadAt ?? null)
	})
})

const options = HtmlLocator.role("button", { name: "Options for Max" })

describe("a muted bot", () => {
	it("mutes it: no dot, its row and count as before when it waits for a yes, and back", async () => {
		const { board, layer } = max()
		board.hosted.stood(TALK, "idle", 20)
		board.hosted.stood(TASK, "idle", 21)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage(null), {})
			yield* page.expect(dot).toHaveCount(1)
			yield* page.click(options)
			yield* page.click(HtmlLocator.role("menuitem", { name: "Mute" }))
			yield* page.expect(HtmlLocator.role("img", { name: "Muted" })).toExist()
			yield* page.expect(dot).toHaveCount(0)
			assert.deepStrictEqual(board.hosted.muted(BEA), [MAX])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		board.hosted.stood(TASK, "waiting", 30)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage(null), {})
			yield* page.expect(HtmlLocator.role("link", { name: /^Max/u })).toHaveText(/Needs you/u)
			yield* page.expect(Locator.text("1", { exact: true })).toExist()
			yield* page.click(options)
			yield* page.click(HtmlLocator.role("menuitem", { name: "Unmute" }))
			yield* page.expect(HtmlLocator.role("img", { name: "Muted" })).toBeAbsent()
			assert.deepStrictEqual(board.hosted.muted(BEA), [])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("the browser notice when a bot waits", () => {
	const NOTHING_WAITS = "bots-waiting:"
	const { board } = max()
	const bots = board.hosted.of(BEA)
	const at = (standing: BotChat["standing"]) =>
		board.hosted.chatsOf(BEA).map((chat) => (chat.id === TASK ? { ...chat, standing } : chat))
	const notice = ShowBrowserNotice.make({
		title: "Max needs you",
		body: "It waits for your answer in its chat.",
		tag: `kira-bot-${TASK}`,
	}).pipe(
		Command.map((pressed) =>
			pressed ? BotsNeedYouMessage.PressedNotice({ chat: TASK }) : Component.noop,
		),
	)
	const play = (over: {
		readonly first: BotChat["standing"]
		readonly visible: boolean
		readonly browser: boolean
	}) =>
		Effect.map(HtmlScene.make(BotsNeedYou, { open: null, group: null }), (s) =>
			s
				.loaded("bots", bots)
				.loaded("shared", [])
				.loaded("muted", [])
				.loaded("groups", { groups: [] })
				.loaded("notify", { browser: over.browser, sound: false })
				.loaded("chats", at(over.first))
				.subscription(
					over.first === "waiting" ? `bots-waiting:"${TASK}"` : NOTHING_WAITS,
					BotsNeedYouMessage.Waits({ chats: over.first === "waiting" ? [TASK] : [] }),
				)
				.visibility(over.visible)
				.loaded("chats", at("waiting"))
				.subscription(`bots-waiting:"${TASK}"`, BotsNeedYouMessage.Waits({ chats: [TASK] })),
		)
	const run = <A>(work: Effect.Effect<A, never, never>) => Effect.runSync(work)

	it("comes when a chat turns to wait behind another tab, and opens that chat", () => {
		run(
			Effect.scoped(
				Effect.map(play({ first: "working", visible: false, browser: true }), (s) => {
					s.expectHas(notice)
						.resolve(ShowBrowserNotice, true)
						.expectExact(FollowLink.make({ href: `/bots/chats/${TASK}` }).pipe(Command.asNoop))
						.resolve(FollowLink, "navigated")
				}),
			),
		)
	})

	it("does not come in front, when notices are off, or for what waited as the tab opened", () => {
		for (const quiet of [
			{ first: "working", visible: true, browser: true },
			{ first: "working", visible: false, browser: false },
			{ first: "waiting", visible: false, browser: true },
		] as const) {
			run(
				Effect.scoped(
					Effect.map(play(quiet), (s) => {
						s.expectNone()
					}),
				),
			)
		}
	})
})
