import { BotClient } from "../src/BotClient.ts"
import type { Board } from "@kira/board/Board"
import type { CodeEvent } from "@kira/board/CodeFeed"
import { person } from "@kira/board/Values"
import { Effect, Layer, Schema, SubscriptionRef } from "effect"
import { SecureRandom } from "effect/crypto"
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http"
import { Html } from "effect/ui/html"
import { HtmlPlay } from "effect/ui/html/testing"
import { ToastProvider } from "effect/ui/kit"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, beforeEach, describe, it, vi } from "vitest"
import { BotChatFiles, ChatFeedOf, SendToBot } from "../src/bots/Chat.ts"
import { BotChatPage } from "../src/bots/ChatPage.ts"
import { BotLibraryOf, BotsLibraryOf, KeptFilesOf } from "../src/bots/LibraryReads.ts"
import { AnswerBotAsk, BrowserLink } from "../src/BrowserPane.ts"
import { CodeFilesReads } from "../src/SavedFiles.ts"
import { CodeFeedOf } from "../src/CodeRun.ts"
import { CodeSessionPage } from "../src/CodeSessionPage.ts"
import type * as KiraSaid from "../src/KiraSaid.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { WaitingLayers } from "../src/WaitingMessages.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { hearing } from "./Hearing.ts"
import { BEA, StageMessage, world } from "./world.ts"

// How many times a page draws each turn of a long conversation while a reply comes in. A turn's
// name is made once in each drawing of it, so each naming counted is a drawing. Played, not a scene:
// a scene draws every lazy view again each time, so it would count what no browser does.

const drawn = vi.hoisted(() => new Map<string, number>())
vi.mock("../src/KiraSaid.ts", async (original) => {
	const real = await original<typeof KiraSaid>()
	return {
		...real,
		openedLabel: (opening: Parameters<typeof real.openedLabel>[0]) => {
			const name = real.openedLabel(opening)
			drawn.set(name, (drawn.get(name) ?? 0) + 1)
			return name
		},
	}
})
beforeEach(() => drawn.clear())

const MAX = `agent_${"d".repeat(32)}`
const CHAT = `chat_${"1".repeat(32)}`
const SESSION = "code_one"
const TURNS = 30
const PIECES = 10

const event = (seq: number, type: string, text: string): CodeEvent => ({
	seq,
	id: `e${seq}`,
	type,
	at: new Date(Date.UTC(2026, 0, 1) + seq * 1000).toISOString(),
	text,
	tool: null,
	toolId: null,
	kind: null,
	isError: false,
	tokens: 0,
	change: null,
})

/** Turns that are over, then one just asked. */
const told = [
	...Array.from({ length: TURNS }, (_, at) => [
		event(at * 3 + 1, "user.message", `Question ${at + 1}`),
		event(at * 3 + 2, "agent.message", `Answer ${at + 1}`),
		event(at * 3 + 3, "session.status_idle", "end_turn"),
	]).flat(),
	event(TURNS * 3 + 1, "user.message", "The last question"),
].map((each) => ({ _tag: "Event" as const, event: each }))

const piece = (n: number) =>
	({ _tag: "Preview", id: `e${TURNS * 3 + 2}`, text: `So far ${n}` }) as const

/** What was drawn while the reply came in: how often a finished turn was, and the one being written. */
const counted = () => ({
	finished: Array.from({ length: TURNS }, (_, at) => drawn.get(`Turn: Question ${at + 1}`) ?? 0),
	writing: drawn.get("Turn: The last question") ?? 0,
})
const NONE = Array.from({ length: TURNS }, () => 0)

/** The page under test, as the app places it. */
const stage = (kind: "code" | "bot") =>
	Html.component({ name: "Stage", model: Schema.Struct({}), message: StageMessage }).make({
		init: () => ({}),
		update: ($) => $.model,
		view: (h) =>
			LocaleProvider(h, {
				props: { locale: "en", labels: KIRA_WORDS },
				view: () =>
					NowProvider(h, {
						view: () =>
							ToastProvider(h, {
								props: {},
								view: () =>
									h.div.children(
										kind === "bot" && BotChatPage(h, { key: "bot", props: { id: CHAT } }),
										kind === "code" && CodeSessionPage(h, { key: "code", props: { id: SESSION } }),
									),
							}),
					}),
			}),
	})

const chat = (board: Board) => {
	board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, person(BEA, 3), null)
	board.hosted.made(MAX, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 4)
	board.hosted.startChat({ id: CHAT, bot: MAX, text: "Question 1" }, person(BEA, 5))
	board.hosted.attach(CHAT, "run_1", 6)
}
const session = (board: Board) => {
	board.code.host(
		{ id: SESSION, title: "Question 1", prompt: "Question 1", model: "sonnet" },
		person(BEA, 2),
		"s1",
	)
	board.code.attach(SESSION, "run_1", person(BEA, 3), "a1")
}

/** A server that has nothing else to say: what waits is none. */
const quiet = Layer.succeed(
	HttpClient.HttpClient,
	HttpClient.make((request) =>
		Effect.sync(() => HttpClientResponse.fromWeb(request, Response.json({ waiting: [] }))),
	).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl("http://kira"))),
)

describe.each([
	{ of: "a bot's chat", kind: "bot", more: chat },
	{ of: "a Code session", kind: "code", more: session },
] as const)("$of, while a reply comes in", ({ kind, more }) => {
	it("draws the turn the reply is in, and none of those before it", async () => {
		await Effect.gen(function* () {
			const hears = hearing()
			const feed = yield* SubscriptionRef.make(hears(...told, piece(0)))
			const heard = () => SubscriptionRef.changes(feed)
			const layer = Layer.mergeAll(
				Layer.fresh(WaitingLayers),
				SendToBot.layer,
				BrowserLink.layer,
				AnswerBotAsk.layer,
				BotChatFiles.layer.pipe(Layer.provide(BotClient.layer)),
				Layer.mergeAll(BotLibraryOf.layer, BotsLibraryOf.layer, KeptFilesOf.layer).pipe(
					Layer.provide(BotClient.layer),
				),
				CodeFilesReads,
				ChatFeedOf.toLayer(heard),
				CodeFeedOf.toLayer(heard),
			).pipe(
				Layer.provide(SecureRandom.layerWebCrypto),
				Layer.provideMerge(quiet),
				Layer.provideMerge(world(more, ["sonnet"]).layer),
			)
			yield* Effect.gen(function* () {
				const page = yield* HtmlPlay.make(stage(kind), {})
				yield* page.expect(Locator.text("So far 0")).toExist()
				// each was drawn as the page opened, so the count sees them
				assert.isTrue(counted().finished.every((times) => times > 0))
				drawn.clear()
				for (let n = 1; n <= PIECES; n += 1) {
					yield* SubscriptionRef.set(feed, hears(piece(n)))
					// said from outside the page, which the page's own steps do not wait for
					yield* TestHost.settle
					yield* page.expect(Locator.text(`So far ${n}`)).toExist()
				}
				assert.deepStrictEqual(counted().finished, NONE)
				assert.isAtLeast(counted().writing, PIECES)
			}).pipe(Effect.provide(layer))
		}).pipe(Effect.scoped, Effect.runPromise)
	})
})
