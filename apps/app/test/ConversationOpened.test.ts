import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { assert, describe, it } from "vitest"
import { BotChatPage } from "../src/bots/ChatPage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A conversation's page says where the person last was: opening it moves the mark (Landing.ts).
// The page announces the open itself — reads and bots' answers mark nothing.

const MAX = `agent_${"a".repeat(32)}`
const CHAT = `chat_${"1".repeat(32)}`

const ThePage = Html.component({
	name: "ThePage",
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
							view: () => BotChatPage(h, { key: "page", props: { id: CHAT } }),
						}),
				}),
		}),
})

describe("a conversation's page announces itself", () => {
	it("marks the conversation opened by its person", async () => {
		const { board, layer } = world((made) => {
			made.hosted.make(
				{ id: MAX, name: "Max", emoji: "🦊", instructions: "" },
				person(BEA, 3),
				null,
			)
			made.hosted.startChat({ id: CHAT, bot: MAX, text: "First words", main: true }, person(BEA, 5))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ThePage, {})
			yield* page.expect(HtmlLocator.role("link", { name: /^Max/u })).toExist()
			const opened = board.opened.list(BEA)
			assert.deepStrictEqual(
				opened.map((each) => each.conversation),
				[CHAT],
			)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
