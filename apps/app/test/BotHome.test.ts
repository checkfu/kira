import { person } from "@kira/board/Values"
import { Effect, Option, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { assert, describe, it } from "vitest"
import { BotHome } from "../src/bots/Bot.ts"
import { NowProvider } from "../src/Now.ts"
import { AppRoute } from "../src/routes.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

const MAX = `agent_${"d".repeat(32)}`
const CHAT = `chat_${"1".repeat(32)}`

const TheBot = Html.component({
	name: "TheBot",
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
							view: () => BotHome(h, { key: "page", props: { id: MAX } }),
						}),
				}),
		}),
})

describe("one of your bots", () => {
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
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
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
