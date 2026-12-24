import type { Board } from "@kira/board/Board"
import { framing } from "@kira/board/BotGroups"
import type { GroupTo } from "@kira/board/BotGroups"
import { CodeHostFailed } from "@kira/wire/CodeApi"
import type { CodeEvent } from "@kira/board/CodeFeed"
import { person } from "@kira/board/Values"
import { Effect, Layer, Schema, Stream } from "effect"
import type { View } from "effect/ui"
import { SecureRandom } from "effect/crypto"
import { FetchHttpClient } from "effect/http"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { BotChatFiles, ChatFeedOf, SendToBot } from "../src/bots/Chat.ts"
import {
	AnswerPass,
	EditGroup,
	GiveToBot,
	GroupOf,
	GroupsOf,
	MakeGroup,
	PutAwayGroup,
	SayToGroup,
	TakeBackFromGroup,
} from "../src/bots/GroupCalls.ts"
import { BotGroupPage } from "../src/bots/GroupPage.ts"
import { begunBy, roundsOf } from "../src/bots/GroupRounds.ts"
import { AnswerBotAsk, BrowserLink } from "../src/BrowserPane.ts"
import { turnsOf } from "../src/CodeRun.ts"
import { NowProvider } from "../src/Now.ts"
import { GetDoor } from "../src/settings/Door.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { ToastProvider } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A group of a person's own bots: its page is one conversation, each message with its bot's answer
// under it, read from a real group on a board in memory and a feed as the agents' host tells it.

const MAX = `agent_${"a".repeat(32)}`
const SAM = `agent_${"b".repeat(32)}`
const GROUP = "group_abcdefgh"

const staged = <R>(
	name: string,
	screen: (h: Html.H<typeof StageMessage.Type>) => View.Content<typeof StageMessage.Type, R>,
) =>
	Html.component({ name, model: Schema.Struct({}), message: StageMessage }).make({
		init: () => ({}),
		update: ($) => $.model,
		view: (h) =>
			LocaleProvider(h, {
				props: { locale: "en", labels: KIRA_WORDS },
				view: () =>
					NowProvider(h, {
						key: "now",
						view: () => ToastProvider(h, { view: () => screen(h) }),
					}),
			}),
	})
const PageStage = staged("GroupPageStage", (h) =>
	BotGroupPage(h, { key: "group", props: { id: GROUP } }),
)

/** Bea's two bots that live in kira, ready to answer. */
const twoBots = (board: Board, names: readonly [string, string] = ["Max", "Sam"]) => {
	for (const [id, name, emoji] of [
		[MAX, names[0], "hexagon-teal"],
		[SAM, names[1], "drop-blue"],
	] as const) {
		board.hosted.make({ id, name, emoji, instructions: "" }, person(BEA, 3), null)
		board.hosted.made(id, { agent: `host-${name}`, vault: "v", keyDigest: name }, 4)
	}
}
const planning = (board: Board, names?: readonly [string, string]) => {
	twoBots(board, names)
	board.botGroups.create(
		{ id: GROUP, title: "Planning", bots: [MAX, SAM], lead: MAX },
		person(BEA, 5),
		"made",
	)
}
/** Bea writes to a bot of the group, and it has its run on the host, at rest or at work. */
const said = (
	board: Board,
	bot: string,
	text: string,
	at: number,
	standing: "idle" | "working",
) => {
	const sent = board.botGroups.say(GROUP, text, person(BEA, at), bot)
	if (sent._tag === "Waits") {
		throw new Error("the group is busy")
	}
	if (sent._tag === "Start") {
		board.hosted.attach(sent.chat, `run_${sent.chat}`, at)
	}
	board.hosted.stood(sent.chat, standing, at)
	return sent.chat
}

const iso = (at: number) => new Date(at).toISOString()
const event = (
	seq: number,
	type: string,
	at: number,
	text: string,
	more: Partial<CodeEvent> = {},
) => ({
	seq,
	id: `e${seq}`,
	type,
	at: iso(at),
	text,
	tool: null,
	toolId: null,
	kind: null,
	isError: false,
	tokens: 0,
	change: null,
	...more,
})
const framed = (name: string, text: string) =>
	`${framing({ id: GROUP, title: "Planning" }, name, ["Max", "Sam"])}\n${text}`

interface Done {
	readonly said: Array<{ id: string; text: string; to: GroupTo | null }>
	readonly given: Array<{ seq: number; bot: string }>
	readonly passes: Array<{ seq: number; yes: boolean }>
	readonly made: Array<{ title: string; bots: ReadonlyArray<string>; lead: string }>
	readonly stopped: Array<string>
	readonly tookBack: Array<number>
}
const none = (): Done => ({ said: [], given: [], passes: [], made: [], stopped: [], tookBack: [] })

const serving = (
	seed: (board: Board) => void,
	done: Done,
	feeds: Record<string, ReadonlyArray<CodeEvent>> = {},
	refuse: string | null = null,
) => {
	let board: Board | undefined
	const base = world((made) => {
		board = made
		seed(made)
	}).layer
	const read = <A>(from: (board: Board) => A) =>
		Effect.suspend(() =>
			board === undefined
				? Effect.fail(new CodeHostFailed({ error: "No board" }))
				: Effect.succeed(from(board)),
		)
	return Layer.mergeAll(
		base,
		FetchHttpClient.layer,
		BrowserLink.layer.pipe(Layer.provide(FetchHttpClient.layer)),
		AnswerBotAsk.layer.pipe(Layer.provide(FetchHttpClient.layer)),
		SecureRandom.layerWebCrypto,
		GetDoor.toLayer(Effect.succeed(() => Effect.succeed({ url: null }))),
		BotChatFiles.toLayer(Effect.succeed(() => Effect.succeed([]))),
		ChatFeedOf.toLayer(({ id }) =>
			Stream.make({ events: feeds[id] ?? [], preview: null, lost: false, gone: false }).pipe(
				Stream.concat(Stream.never),
			),
		),
		GroupOf.toLayer(
			Effect.succeed(({ id }) => read((made) => made.botGroups.view(id, person(BEA, 9)))),
		),
		GroupsOf.toLayer(
			Effect.succeed(() => read((made) => ({ groups: made.botGroups.list(person(BEA, 9)) }))),
		),
		SayToGroup.toLayer(
			Effect.succeed((args) =>
				refuse === null ? Effect.sync(() => void done.said.push(args)) : Effect.fail(refuse),
			),
		),
		GiveToBot.toLayer(
			Effect.succeed(({ seq, bot }) => Effect.sync(() => void done.given.push({ seq, bot }))),
		),
		EditGroup.toLayer(
			Effect.succeed(({ id, changes }) =>
				Effect.asVoid(
					read((made) => {
						for (const { field, was, to } of changes) {
							made.botGroups.edit(id, field, was, to, person(BEA, 30), `edit-${field}`)
						}
					}),
				).pipe(Effect.mapError((failed) => failed.error)),
			),
		),
		AnswerPass.toLayer(
			Effect.succeed(({ seq, yes }) => Effect.sync(() => void done.passes.push({ seq, yes }))),
		),
		SendToBot.toLayer(
			Effect.succeed(({ id, text }) =>
				Effect.sync(() => {
					if (text === null) {
						done.stopped.push(id)
					}
				}),
			),
		),
		MakeGroup.toLayer(
			Effect.succeed((args) =>
				refuse === null
					? Effect.sync(() => {
							done.made.push(args)
							return GROUP
						})
					: Effect.fail(refuse),
			),
		),
		TakeBackFromGroup.toLayer(
			Effect.succeed(({ seq }) => Effect.sync(() => void done.tookBack.push(seq))),
		),
		PutAwayGroup.toLayer(Effect.succeed(() => Effect.void)),
	)
}

const box = HtmlLocator.role("combobox", { name: "Write to the conversation" })
const bubble = (name: RegExp) => HtmlLocator.role("article", { name })

describe("a group's page", () => {
	it("is one conversation: each message with its bot's name and its answer under it, and none of kira's own words", async () => {
		const feeds: Record<string, ReadonlyArray<CodeEvent>> = {}
		const layer = serving(
			(board) => {
				planning(board)
				const max = said(board, MAX, "Plan the week", 10_000, "idle")
				const sam = said(board, SAM, "What is the budget?", 20_000, "idle")
				said(board, MAX, "Thanks, shorter", 30_000, "idle")
				feeds[max] = [
					event(1, "user.message", 10_100, framed("Max", "Plan the week")),
					event(2, "agent.message", 10_200, "Monday first."),
					event(3, "session.status_idle", 10_300, "end_turn"),
					event(4, "user.message", 30_100, "Thanks, shorter"),
					event(5, "agent.message", 30_200, "Monday."),
					event(6, "session.status_idle", 30_300, "end_turn"),
				]
				feeds[sam] = [
					event(1, "user.message", 20_100, framed("Sam", "What is the budget?")),
					event(2, "agent.message", 20_200, "Ten thousand."),
					event(3, "session.status_idle", 20_300, "end_turn"),
				]
			},
			none(),
			feeds,
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(PageStage, {})
			for (const [name, words, answer] of [
				[/To Max: Plan the week/u, "Plan the week", "Monday first."],
				[/To Sam: What is the budget/u, "What is the budget?", "Ten thousand."],
				[/To Max: Thanks, shorter/u, "Thanks, shorter", "Monday."],
			] as const) {
				yield* page.expect(Locator.inside(bubble(name), Locator.text(words))).toExist()
				yield* page.expect(Locator.inside(bubble(name), Locator.text(answer))).toExist()
			}
			yield* page
				.expect(Locator.inside(bubble(/To Sam/u), Locator.text("Sam", { exact: true })))
				.toExist()
			yield* page.expect(Locator.text("kira here", { exact: false })).toBeAbsent()
			yield* page.expect(Locator.text("hexagon-teal", { exact: false })).toBeAbsent()
			assert.strictEqual(page.root.head().title, "Planning")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("has its bots in the bar, each with how it stands", async () => {
		const layer = serving((board) => {
			planning(board)
			said(board, MAX, "Plan the week", 10, "idle")
		}, none())
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(PageStage, {})
			const bar = Locator.tag("header")
			yield* page
				.expect(Locator.inside(bar, HtmlLocator.role("link", { name: "Max, ready" })))
				.toExist()
			yield* page
				.expect(Locator.inside(bar, HtmlLocator.role("link", { name: "Sam, not spoken to yet" })))
				.toHaveAttribute("href", `/bots/yours/${SAM}`)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says in words why a bot could not start, and who needs its person, not only by faces", async () => {
		const layer = serving((board) => {
			planning(board)
			said(board, MAX, "Plan the week", 10, "idle")
			// its chat begun, and the host would not start its run
			const sent = board.botGroups.say(GROUP, "What is the budget?", person(BEA, 20), SAM)
			assert(sent._tag === "Start")
			board.hosted.failChat(sent.chat, "The agent service refused to start it.", 30)
		}, none())
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(PageStage, {})
			yield* page
				.expect(Locator.text("Sam couldn't start: The agent service refused to start it."))
				.toExist()
			yield* page.expect(Locator.text("· couldn't start")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("writes to the lead, to the bot picked, or to the one the words name", async () => {
		const done = none()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(PageStage, {})
			const send = HtmlLocator.role("button", { name: "Send" })
			yield* page.type(box, "Plan the week")
			yield* page.click(send)
			yield* page.type(box, "@Sam and you?")
			yield* page.click(send)
			yield* page.change(HtmlLocator.label("Who answers"), SAM)
			yield* page.type(box, "The budget?")
			yield* page.click(send)
		}).pipe(
			Effect.scoped,
			Effect.provide(serving((board) => planning(board), done)),
			Effect.runPromise,
		)
		assert.deepStrictEqual(done.said, [
			{ id: GROUP, text: "Plan the week", to: MAX },
			{ id: GROUP, text: "@Sam and you?", to: SAM },
			{ id: GROUP, text: "The budget?", to: SAM },
		])
	})

	it("offers a bot by its whole name, and Enter takes the name before it sends anything", async () => {
		const done = none()
		const layer = serving((board) => planning(board, ["Check helper", "Check build"]), done)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(PageStage, {})
			const offered = (name: string) =>
				HtmlLocator.role("option", { name: new RegExp(`^${name}`, "u") })
			yield* page.type(box, "@")
			yield* page.expect(offered("Check helper")).toExist()
			yield* page.expect(offered("Check build")).toExist()
			yield* page.type(box, "@Check b")
			yield* page.expect(offered("Check helper")).toBeAbsent()
			yield* page.expect(offered("Check build")).toExist()
			yield* page.keydown(box, "Enter")
			yield* page.expect(box).toHaveValue("@Check build ")
			assert.deepStrictEqual(done.said, [])
			yield* page.type(box, "@Check build hello")
			yield* page.keydown(box, "Enter")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(done.said, [{ id: GROUP, text: "@Check build hello", to: SAM }])
	})

	it("writes to every bot the words name, and to all of them for @everyone", async () => {
		const done = none()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(PageStage, {})
			yield* page.type(box, "@Sam what did @Max say?")
			yield* page.click(HtmlLocator.role("button", { name: "Send" }))
			yield* page.type(box, "@everyone hello")
			yield* page.click(HtmlLocator.role("button", { name: "Send" }))
			// the next words still go to the one they went to before those
			yield* page.expect(HtmlLocator.label("Who answers")).toHaveValue(MAX)
			yield* page.change(HtmlLocator.label("Who answers"), "everyone")
			yield* page.type(box, "all of you")
			yield* page.click(HtmlLocator.role("button", { name: "Send" }))
		}).pipe(
			Effect.scoped,
			Effect.provide(serving((board) => planning(board), done)),
			Effect.runPromise,
		)
		assert.deepStrictEqual(
			done.said.map((each) => each.to),
			[[SAM, MAX], "everyone", "everyone"],
		)
	})

	it("says who answers and what every bot is told, changed in its settings", async () => {
		const done = none()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(PageStage, {})
			const dialog = HtmlLocator.role("dialog", { name: "How this conversation works" })
			const answers = HtmlLocator.label("When you name no bot")
			const told = HtmlLocator.label("Instructions for this conversation")
			yield* page.click(HtmlLocator.role("button", { name: "Settings" }))
			yield* page.expect(answers).toHaveValue("lead")
			yield* page.change(answers, "mentions")
			yield* page.type(told, "Answer in Dutch.")
			yield* page.click(HtmlLocator.role("button", { name: "Save" }))
			yield* page.expect(dialog).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Settings" }))
			yield* page.expect(answers).toHaveValue("mentions")
			yield* page.expect(told).toHaveValue("Answer in Dutch.")
			yield* page.click(HtmlLocator.role("button", { name: "Cancel" }))
			yield* page.type(box, "Thinking aloud")
			yield* page.click(HtmlLocator.role("button", { name: "Send" }))
		}).pipe(
			Effect.scoped,
			Effect.provide(serving((board) => planning(board), done)),
			Effect.runPromise,
		)
		assert.deepStrictEqual(
			done.said.map((each) => each.to),
			[null],
		)
	})

	it("shows words no bot has, and sends them to the one picked", async () => {
		const done = none()
		const layer = serving((board) => {
			planning(board)
			board.botGroups.edit(GROUP, "answers", "lead", "mentions", person(BEA, 6), "named")
			board.botGroups.say(GROUP, "Thinking aloud", person(BEA, 10))
		}, done)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(PageStage, {})
			yield* page.expect(bubble(/To nobody: Thinking aloud/u)).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Send to…" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Sam" }))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(done.given, [{ seq: 1, bot: SAM }])
	})

	it("says kira picked the bot, and sends the same words to another", async () => {
		const done = none()
		const layer = serving((board) => {
			planning(board)
			board.botGroups.edit(GROUP, "answers", "lead", "automatic", person(BEA, 6), "auto")
			const sent = board.botGroups.say(GROUP, "The budget?", person(BEA, 10), SAM, null, true)
			assert.strictEqual(sent._tag, "Start")
		}, done)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(PageStage, {})
			yield* page.expect(Locator.text("kira picked Sam")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Send to another bot" }))
			yield* page.expect(HtmlLocator.role("menuitem", { name: "Sam" })).toBeAbsent()
			yield* page.click(HtmlLocator.role("menuitem", { name: "Max" }))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(done.said, [{ id: GROUP, text: "The budget?", to: MAX }])
	})

	it("stays on the bot last written to, by name or by pick, and opens on it", async () => {
		const done = none()
		const layer = serving((board) => {
			planning(board)
			said(board, MAX, "Plan the week", 10, "idle")
			said(board, SAM, "The budget?", 20, "idle")
		}, done)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(PageStage, {})
			const answers = HtmlLocator.label("Who answers")
			const send = HtmlLocator.role("button", { name: "Send" })
			yield* page.expect(answers).toHaveValue(SAM)
			yield* page.type(box, "@Max and you?")
			yield* page.click(send)
			yield* page.expect(answers).toHaveValue(MAX)
			yield* page.change(answers, SAM)
			yield* page.type(box, "@Max again")
			yield* page.click(send)
			yield* page.expect(answers).toHaveValue(MAX)
			yield* page.type(box, "thanks")
			yield* page.click(send)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(
			done.said.map((each) => each.to),
			[MAX, MAX, MAX],
		)
	})

	it("says the server's words when a message won't go, and keeps it in the box", async () => {
		const done = none()
		const layer = serving(
			(board) => planning(board),
			done,
			{},
			"Max isn't ready to answer just now.",
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(PageStage, {})
			yield* page.type(box, "hello")
			yield* page.click(HtmlLocator.role("button", { name: "Send" }))
			yield* page
				.expect(Locator.text("Max isn't ready to answer just now.", { exact: false }))
				.toExist()
			yield* page.expect(box).toHaveValue("hello")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(done.said, [])
	})

	it("sends no side question to the bots, says where to ask one, and keeps it in the box", async () => {
		const done = none()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(PageStage, {})
			yield* page.type(box, "/aside is Friday free?")
			yield* page.click(HtmlLocator.role("button", { name: "Send" }))
			yield* page
				.expect(Locator.text("A side question is asked of one bot.", { exact: false }))
				.toExist()
			yield* page.expect(box).toHaveValue("/aside is Friday free?")
		}).pipe(
			Effect.scoped,
			Effect.provide(serving((board) => planning(board), done)),
			Effect.runPromise,
		)
		assert.deepStrictEqual(done.said, [])
	})

	it("takes words while a bot answers, saying which, and stops it from there", async () => {
		const done = none()
		let chat = ""
		const layer = serving((board) => {
			planning(board)
			chat = said(board, MAX, "Plan the week", 10, "working")
		}, done)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(PageStage, {})
			yield* page
				.expect(box)
				.toHaveAttribute("placeholder", "Max is answering. What you write goes after it…")
			yield* page.click(HtmlLocator.role("button", { name: "Stop now" }))
			yield* page.type(box, "@Sam and you?")
			yield* page.click(HtmlLocator.role("button", { name: /Queue/u }))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(done.stopped, [chat])
		assert.deepStrictEqual(done.said, [{ id: GROUP, text: "@Sam and you?", to: SAM }])
	})

	it("lists what waits with the bot it is for, and takes one back into the box", async () => {
		const done = none()
		const layer = serving((board) => {
			planning(board)
			said(board, MAX, "Plan the week", 10, "working")
			board.botGroups.say(GROUP, "And the budget?", person(BEA, 11), SAM)
		}, done)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(PageStage, {})
			const list = HtmlLocator.role("region", { name: "Waiting for the bots" })
			yield* page.expect(Locator.inside(list, Locator.text("And the budget?"))).toExist()
			yield* page.expect(Locator.inside(list, Locator.text("To Sam"))).toExist()
			// it is not yet part of the conversation
			yield* page.expect(bubble(/And the budget/u)).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Take back: And the budget?" }))
			yield* page.expect(box).toHaveValue("And the budget?")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(done.tookBack, [2])
	})

	it("sends a suggestion only when it is pressed, and says no on request", async () => {
		const done = none()
		const layer = serving((board) => {
			planning(board)
			said(board, MAX, "Plan the week", 10, "idle")
			board.botGroups.offer(GROUP, MAX, SAM, "Sam knows the budget", {
				...person(BEA, 11),
				by: MAX,
				kind: "agent",
			})
		}, done)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(PageStage, {})
			yield* page
				.expect(Locator.text("Max suggests that Sam answers next: Sam knows the budget"))
				.toExist()
			assert.deepStrictEqual(done.passes, [])
			yield* page.click(HtmlLocator.role("button", { name: "No" }))
			yield* page.click(HtmlLocator.role("button", { name: "Let Sam answer" }))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(done.passes, [
			{ seq: 2, yes: false },
			{ seq: 2, yes: true },
		])
	})
})

describe("which answers belong to which message", () => {
	const sent = (seq: number, text: string, at: number) =>
		({ _tag: "Said", seq, bot: MAX, text, at, picked: false }) as const
	const chat = (...messages: ReadonlyArray<readonly [string, number]>) =>
		turnsOf(
			messages.flatMap(([text, at], index) => [
				event(index * 2 + 1, "user.message", at, text),
				event(index * 2 + 2, "session.status_idle", at + 1, "end_turn"),
			]),
			null,
		)
	const prompts = (
		messages: Parameters<typeof roundsOf>[0],
		turns: Parameters<typeof roundsOf>[1],
	) =>
		[...roundsOf(messages, turns)].map(([seq, round]) => [seq, round.map((turn) => turn.startedAt)])

	it("keeps what the bot was told between two messages with the one before it", () => {
		assert.deepStrictEqual(
			prompts(
				[sent(1, "One", 100_000), sent(4, "Two", 300_000)],
				chat([framed("Max", "One"), 100_100], ["You may: yes.", 200_000], ["Two", 300_100]),
			),
			[
				[1, [iso(100_100), iso(200_000)]],
				[4, [iso(300_100)]],
			],
		)
	})

	it("does not give a message words of the same spelling said long before it was sent", () => {
		assert.deepStrictEqual(
			prompts(
				[sent(1, "One", 100_000), sent(4, "yes", 300_000)],
				chat([framed("Max", "One"), 100_100], ["yes", 200_000], ["yes", 300_100]),
			),
			[
				[1, [iso(100_100), iso(200_000)]],
				[4, [iso(300_100)]],
			],
		)
	})

	it("draws what a conversation held before it was a group as it was, over the first message", () => {
		const first = sent(1, "One", 100_000)
		const round = roundsOf([first], chat(["Hello", 10_000], ["One", 100_100])).get(1) ?? []
		assert.deepStrictEqual(
			round.map((turn) => turn.prompt),
			["Hello", "One"],
		)
		assert.strictEqual(begunBy(first, round)?.prompt, "One")
	})

	it("goes past a message that never reached the bot", () => {
		assert.deepStrictEqual(
			prompts(
				[sent(1, "One", 100_000), sent(2, "Lost", 200_000), sent(3, "Three", 300_000)],
				chat([framed("Max", "One"), 100_100], ["Three", 300_100]),
			),
			[
				[1, [iso(100_100)]],
				[3, [iso(300_100)]],
			],
		)
	})
})
