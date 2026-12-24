import { BotClient } from "../src/BotClient.ts"
import { UNSURE_AFTER } from "@kira/board/CodeWaiting"
import { person } from "@kira/board/Values"
import { Effect, Layer, Schema, Stream } from "effect"
import { SecureRandom } from "effect/crypto"
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { ToastProvider } from "effect/ui/kit"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { BotChatFiles, ChatFeedOf, SendToBot } from "../src/bots/Chat.ts"
import { AnswerBotAsk, BrowserLink } from "../src/BrowserPane.ts"
import { BotChatPage } from "../src/bots/ChatPage.ts"
import { BotLibraryOf, BotsLibraryOf, KeptFilesOf } from "../src/bots/LibraryReads.ts"
import { CodeFilesReads } from "../src/SavedFiles.ts"
import { CodeSessionPage } from "../src/CodeSessionPage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { WaitingLayers } from "../src/WaitingMessages.ts"
import type { WaitingOne } from "../src/WaitingMessages.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"
import type { Board } from "@kira/board/Board"

// A message waiting for an agent, pressed on the page it is on: the real commands, over a server that
// answers as kira's does (a list, and 204 with nothing in it). A command replaced by a test's own
// can't tell that the one the app has asks for what isn't there.

const SESSION = "code_one"
const MAX = `agent_${"d".repeat(32)}`
const CHAT = `chat_${"1".repeat(32)}`
const STUDIO = `machine_${"a".repeat(32)}`

const one = (more: Partial<WaitingOne> = {}): WaitingOne => ({
	id: "wait_1",
	text: "then add a test",
	at: 1,
	state: "Waiting",
	sendingAt: null,
	...more,
})
/** Claimed long ago and never heard of: the clock of these tests stands at 0. */
const unsure = one({ state: "Sending", sendingAt: -(UNSURE_AFTER + 1) })

/** kira's server, for what waits: what was asked of it, and the list as it then is. */
const server = (waiting: ReadonlyArray<WaitingOne>, changed: boolean) => {
	const asked: Array<string> = []
	let left = waiting
	const client = HttpClient.make((request) =>
		Effect.sync(() => {
			const path = new URL(request.url, "http://kira").pathname
			const answer = (response: Response) => HttpClientResponse.fromWeb(request, response)
			if (request.method === "GET") {
				return answer(
					path.endsWith("/waiting")
						? Response.json({ waiting: left })
						: new Response("", { headers: { "content-type": "text/event-stream" } }),
				)
			}
			asked.push(`${request.method} ${path}`)
			if (request.method === "PATCH" && request.body._tag === "Uint8Array") {
				if (changed) {
					return answer(Response.json({ error: "Already sending." }, { status: 409 }))
				}
				const body = JSON.parse(new TextDecoder().decode(request.body.body))
				assert.deepStrictEqual(body, { was: one().text, text: "corrected" })
				left = left.map((each) => ({ ...each, text: "corrected" }))
				return answer(new Response(null, { status: 204 }))
			}
			left = left.filter((each) => !path.includes(`/waiting/${each.id}`))
			return answer(new Response(null, { status: 204 }))
		}),
	).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl("http://kira")))
	return { asked, layer: Layer.succeed(HttpClient.HttpClient, client) }
}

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

const who = person(BEA, 2)
const hosted = (board: Board) => {
	board.code.host(
		{ id: SESSION, title: "Fix the login bug", prompt: "Fix the login bug", model: "sonnet" },
		person(BEA, Date.now()),
		"s1",
	)
	board.code.attach(SESSION, "run_1", who, "a1")
}
const onMachine = (board: Board) => {
	board.machines.connect({ id: STUDIO, name: "Studio" }, who)
	board.machines.saidAcp(STUDIO, true)
	board.code.start(
		{
			id: SESSION,
			title: "Fix the login bug",
			machine: STUDIO,
			harness: "acp",
			agent: "codex",
			agentName: "Codex",
		},
		who,
		"s1",
	)
	board.code.placed(SESSION, "acp", who, "p1")
}
const withBot = (board: Board) => {
	board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, who, null)
	board.hosted.made(MAX, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 4)
	board.hosted.startChat({ id: CHAT, bot: MAX, text: "What is stuck?" }, person(BEA, 5))
	board.hosted.attach(CHAT, "run_1", 6)
}

const PAGES = [
	{
		of: "a session on the host",
		kind: "code",
		more: hosted,
		box: "Message the agent",
		path: `/api/code/sessions/${SESSION}/waiting/wait_1`,
	},
	{
		of: "a session on a machine",
		kind: "code",
		more: onMachine,
		box: "Message the agent",
		path: `/api/code/sessions/${SESSION}/waiting/wait_1`,
	},
	{
		of: "a bot's chat",
		kind: "bot",
		more: withBot,
		box: "Message Max",
		path: `/api/bots/chats/${CHAT}/waiting/wait_1`,
	},
] as const

/** A button of the message that waits. */
const button = (name: string) => HtmlLocator.role("button", { name: `${name}: then add a test` })

describe.each(PAGES)("a message waiting in $of", ({ kind, more, box, path }) => {
	const field = HtmlLocator.role("combobox", { name: box })
	const opened = (waiting: WaitingOne, changed = false) => {
		const { asked, layer } = server([waiting], changed)
		const board = world(more, ["sonnet"])
		return {
			asked,
			layer: Layer.mergeAll(
				// built here: the world has the same ones, over a client with no server behind it
				Layer.fresh(WaitingLayers),
				SendToBot.layer,
				BrowserLink.layer,
				AnswerBotAsk.layer,
				BotChatFiles.layer.pipe(Layer.provide(BotClient.layer)),
				Layer.mergeAll(BotLibraryOf.layer, BotsLibraryOf.layer, KeptFilesOf.layer).pipe(
					Layer.provide(BotClient.layer),
				),
				CodeFilesReads,
				ChatFeedOf.toLayer(() => Stream.never),
			).pipe(
				Layer.provide(SecureRandom.layerWebCrypto),
				Layer.provideMerge(layer),
				Layer.provideMerge(board.layer),
			),
		}
	}

	const editor = HtmlLocator.role("textbox", { name: "Edit queued message" })
	it("keeps the original on cancel and saves in place for Code alone", async () => {
		const { asked, layer } = opened(one())
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage(kind), {})
			if (kind === "bot") {
				yield* page.expect(button("Edit")).toBeAbsent()
				return
			}
			yield* page.click(button("Edit"))
			yield* page.expect(editor).toHaveValue(one().text)
			yield* page.type(editor, "discard")
			yield* page.click(HtmlLocator.role("button", { name: "Cancel" }))
			yield* page.click(button("Edit"))
			yield* page.expect(editor).toHaveValue(one().text)
			yield* page.type(editor, "corrected")
			yield* page.click(HtmlLocator.role("button", { name: "Save" }))
			yield* page.expect(editor).toBeAbsent()
			yield* page.expect(HtmlLocator.role("button", { name: "Edit: corrected" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(asked, kind === "bot" ? [] : [`PATCH ${path}`])
	})
	if (kind === "code") {
		it("keeps the correction after a conflict without sending another message", async () => {
			const { asked, layer } = opened(one(), true)
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(stage(kind), {})
				yield* page.click(button("Edit"))
				yield* page.type(editor, "corrected")
				yield* page.click(HtmlLocator.role("button", { name: "Save" }))
				yield* page.expect(editor).toHaveValue("corrected")
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
			assert.deepStrictEqual(asked, [`PATCH ${path}`])
		})
	}
	it("taken back, leaves the list, and its words are in the box before what was written", async () => {
		const { asked, layer } = opened(one())
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage(kind), {})
			yield* page.type(field, "and the docs")
			yield* page.click(button("Take back"))
			yield* page.expect(button("Take back")).toBeAbsent()
			yield* page.expect(field).toHaveValue("then add a test\n\nand the docs")
			yield* page.expect(Locator.text("unexpected", { exact: false })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(asked, [`DELETE ${path}`])
	})

	it("deleted, as one that may have been sent, leaves the list and the box as it was", async () => {
		const { asked, layer } = opened(unsure)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage(kind), {})
			yield* page.expect(button("Edit")).toBeAbsent()
			yield* page.click(button("Delete"))
			yield* page.expect(button("Delete")).toBeAbsent()
			yield* page.expect(field).toHaveValue("")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(asked, [`DELETE ${path}`])
	})

	it("sent again, goes to its own address and leaves the list", async () => {
		const { asked, layer } = opened(unsure)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage(kind), {})
			yield* page.click(button("Send again"))
			yield* page.expect(button("Send again")).toBeAbsent()
			yield* page.expect(Locator.text("unexpected", { exact: false })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(asked, [`POST ${path}/send`])
	})
})
