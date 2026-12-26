import type { CodeEvent } from "@kira/board/CodeFeed"
import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Component } from "effect/ui"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay, HtmlScene } from "effect/ui/html/testing"
import { Locator, Scene } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { makeBoard } from "@kira/board/Board"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { BotHome } from "../src/bots/Bot.ts"
import { BotChatPage } from "../src/bots/ChatPage.ts"
import { DELETE_MEANS, unstoppedWords } from "../src/bots/Retired.ts"
import { NowProvider } from "../src/Now.ts"
import { Composer } from "../src/ui/uicontext/components/Composer.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"
import { hearing } from "./Hearing.ts"

// A bot its person retired: its page says so and gives the way back, and what was said with it is
// read and not written to.

const MAX = `agent_${"d".repeat(32)}`
const CHAT = `chat_${"1".repeat(32)}`

const TheBot = Html.component({
	name: "TheRetiredBot",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: () => Component.noop,
	view: (h) =>
		LocaleProvider(h, {
			props: { locale: "en", labels: KIRA_WORDS },
			view: () =>
				NowProvider(h, {
					key: "now",
					view: () =>
						ToastProvider(h, {
							props: {},
							view: () => BotHome(h, { key: "page", props: { id: MAX } }),
						}),
				}),
		}),
})

const withMax = (board: ReturnType<typeof makeBoard>) => {
	board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, person(BEA, 3), null)
	board.hosted.made(MAX, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 4)
	board.hosted.startChat({ id: CHAT, bot: MAX, text: "Sort the report" }, person(BEA, 5))
	board.hosted.attach(CHAT, "run_1", 6)
}

const button = (name: string) => HtmlLocator.role("button", { name })
const question = HtmlLocator.role("dialog", { name: "Delete Max for good?" })

/** How many boxes to write in it has: a scene draws nothing of a child, so they are counted. */
const boxes = (s: { readonly view: Parameters<typeof Scene.children>[0] }) =>
	Scene.children(s.view, Composer).length

describe("a retired bot's page", () => {
	it("lists its conversations, restores it, and deletes it only after saying what is lost", async () => {
		const { board, layer } = world((made) => {
			withMax(made)
			made.disconnectBot(MAX, person(BEA, 7))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheBot, {})
			yield* page
				.expect(HtmlLocator.role("link", { name: /Sort the report/u }))
				.toHaveAttribute("href", `/bots/chats/${CHAT}`)
			yield* page.click(button("Restore"))
			yield* page.expect(button("Retire")).toExist()
			assert.strictEqual(board.hosted.get(MAX)?.state, "ready")
			// a bot that is here has no way to be deleted
			yield* page.expect(button("Delete for good")).toHaveCount(0)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("stays to be read once it is deleted, with nothing left to press", async () => {
		const { board, layer } = world((made) => {
			withMax(made)
			made.disconnectBot(MAX, person(BEA, 7))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheBot, {})
			yield* page.click(button("Delete for good"))
			yield* page.expect(Locator.inside(question, Locator.text(DELETE_MEANS))).toExist()
			yield* page.click(Locator.inside(question, button("Delete for good")))
			yield* page
				.expect(Locator.text("Max was deleted. Your conversations with it stay here to read."))
				.toExist()
			yield* page.expect(HtmlLocator.role("link", { name: /Sort the report/u })).toExist()
			yield* page.expect(button("Restore")).toHaveCount(0)
			assert.deepStrictEqual(board.hosted.life(MAX), { _tag: "Gone" })
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says how many replies could not be stopped", () => {
		assert.match(unstoppedWords(1), /^One reply/u)
		assert.match(unstoppedWords(3), /^3 replies/u)
	})
})

describe("a retired bot's conversation", () => {
	it("is read and exported, and not written to, reset or renamed", () => {
		const board = makeBoard(memory())
		board.people.join(BEA, "Bea", person(BEA, 1))
		withMax(board)
		board.disconnectBot(MAX, person(BEA, 7))
		const said = (seq: number, type: string, text: string): CodeEvent => ({
			seq,
			id: `e${seq}`,
			type,
			at: "2026-01-01T09:30:00Z",
			text,
			tool: null,
			toolId: null,
			kind: null,
			isError: false,
			tokens: 0,
			change: null,
		})
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(BotChatPage, { id: CHAT }), (s) => {
					const hears = hearing()
					s.loaded("pins", [])
					s.loaded("thinking", false)
						.loaded("chat", board.hosted.readChat(CHAT, person(BEA, 8)))
						.loaded("costs", [])
						.loaded("bots", board.hosted.of(BEA))
						.loaded("shared", [])
						.loaded("retired", board.hosted.retired(BEA))
						.loaded("approvals", [])
						.loaded("files", [])
						.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
					for (const each of [
						said(1, "user.message", "Sort the report"),
						said(2, "agent.message", "Sorted by region."),
						said(3, "session.status_idle", "end_turn"),
					]) {
						s.loaded("feed", hears({ _tag: "Event", event: each }))
					}
					// the turn ended: its files are read again
					s.loaded("files", [])
					s.expect(Locator.text("Sorted by region."))
						.toExist()
						.expect(Locator.text("Max is retired. You can read this conversation and export it."))
						.toExist()
						.expect(HtmlLocator.role("textbox", { name: "Title" }))
						.toHaveAttribute("readonly", "")
					assert.strictEqual(boxes(s), 0)
				}),
			),
		)
	})
})

describe("a conversation on a machine its bot was moved from", () => {
	it("is read, says it is over, and leads to where the bot is written to", () => {
		const STUDIO = `machine_${"1".repeat(32)}`
		const board = makeBoard(memory())
		board.people.join(BEA, "Bea", person(BEA, 1))
		board.machines.connect({ id: STUDIO, name: "Studio" }, person(BEA, 2))
		board.machines.saidRunsBots(STUDIO, true)
		board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, person(BEA, 3), null)
		board.hosted.made(MAX, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 4)
		const engine = { machine: STUDIO, tool: "claude", name: "Claude" }
		board.hosted.edit(MAX, { engine }, person(BEA, 5))
		board.hosted.startChat(
			{ id: CHAT, bot: MAX, text: "Sort the report", main: true },
			person(BEA, 6),
		)
		board.botMachines.keyed(CHAT, STUDIO, "k1")
		board.botMachines.placed(CHAT, STUDIO, 7)
		const asked: CodeEvent = {
			seq: 1,
			id: "e1",
			type: "user.message",
			at: "2026-01-01T09:30:00Z",
			text: "Sort the report",
			tool: null,
			toolId: null,
			kind: null,
			isError: false,
			tokens: 0,
			change: null,
		}
		const scene = () => HtmlScene.make(BotChatPage, { id: CHAT })
		const loaded = (s: Effect.Success<ReturnType<typeof scene>>) =>
			s
				.loaded("pins", [])
				.loaded("thinking", false)
				.loaded("chat", board.hosted.readChat(CHAT, person(BEA, 9)))
				.loaded("costs", [])
				.loaded("bots", board.hosted.of(BEA))
				.loaded("shared", [])
				.loaded("approvals", [])
				.loaded("files", [])
				.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
				.loaded("feed", hearing()({ _tag: "Event", event: asked }))
		const shows = (check: (s: ReturnType<typeof loaded>) => void) =>
			Effect.runSync(Effect.scoped(Effect.map(scene(), (s) => check(loaded(s)))))
		const online = board.machines.of(BEA).map((each) => ({ ...each, online: true }))
		const over = Locator.text(
			"This conversation on Studio is over. You can still read it and export it.",
		)
		shows((s) => {
			s.loaded("machines", online)
			s.expect(over).toBeAbsent()
			assert.strictEqual(boxes(s), 1)
		})
		board.hosted.edit(MAX, { engine: null }, person(BEA, 8))
		shows((s) => {
			s.expect(over)
				.toExist()
				.expect(HtmlLocator.role("link", { name: "Write to Max" }))
				.toExist()
			assert.strictEqual(boxes(s), 0)
		})
	})
})
