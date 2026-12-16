import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { InboxNotices } from "../src/InboxNotices.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// KIR-666: Bots is a list of the inbox, what the person's bots told them, apart from what people did.

const TheInbox = Html.component({
	name: "TheInbox",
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
							view: () => InboxNotices(h, { key: "inbox", props: { shows: "bots", open: null } }),
						}),
				}),
		}),
})

const ADA = "ada@example.com"
const REX = `agent_${"b".repeat(32)}`
const CHAT = `chat_${"c".repeat(32)}`

/** A mention of Bea by Ada, and a thing her bot Rex told her. */
const both = () =>
	world((board) => {
		const bea = person(BEA, 2)
		board.people.invite(ADA, bea)
		board.people.join(ADA, "Ada", person(ADA, 2))
		board.channels.create({ id: "c1", title: "general" }, bea, "c1")
		board.messages.post(
			{ id: "m1", homeType: "channel", home: "c1", body: `@${BEA} one` },
			person(ADA, 3),
			"m1",
		)
		board.hosted.make({ id: REX, name: "Rex", emoji: "🦖", instructions: "" }, person(BEA, 5), null)
		board.hosted.made(REX, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 6)
		board.hosted.startChat({ id: CHAT, bot: REX, text: "Find a slot" }, person(BEA, 7))
		board.notices.fromBot({ person: BEA, bot: REX, chat: CHAT, said: "Monday?", key: "t1" }, 8)
	})

describe("the inbox's Bots list", () => {
	it("lists what a bot told, and not what a person did", async () => {
		const { layer } = both()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheInbox, {})
			yield* page.expect(Locator.text("Monday?")).toExist()
			yield* page.expect(Locator.text("Ada mentioned you")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("counts the unread ones for the sidebar", () => {
		const { board } = both()
		const { unread } = board.notices.inbox(BEA)
		assert.deepStrictEqual([unread.all, unread.bots], [2, 1])
	})
})
