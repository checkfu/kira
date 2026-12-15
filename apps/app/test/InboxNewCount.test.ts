import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { InboxNotices } from "../src/InboxNotices.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN by a tester: rows already read still said "· 2 new", "· 6 new". "New" is what an unread
// row has in it; a read row says what happened and nothing about how many.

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
							view: () => InboxNotices(h, { key: "inbox", props: { shows: "all", open: null } }),
						}),
				}),
		}),
})

const ADA = "ada@example.com"
const REX = `agent_${"b".repeat(32)}`
const CHAT = `chat_${"c".repeat(32)}`

/** Two mentions of Bea in one channel, and two things her bot Rex told her: two of each. */
const twiceEach = (read: boolean) =>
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
		board.messages.post(
			{ id: "m2", homeType: "channel", home: "c1", body: `@${BEA} two` },
			person(ADA, 4),
			"m2",
		)
		board.hosted.make({ id: REX, name: "Rex", emoji: "🦖", instructions: "" }, person(BEA, 5), null)
		board.hosted.made(REX, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 6)
		board.hosted.startChat({ id: CHAT, bot: REX, text: "Find a slot" }, person(BEA, 7))
		board.notices.fromBot({ person: BEA, bot: REX, chat: CHAT, said: "Monday?", key: "t1" }, 8)
		board.notices.fromBot({ person: BEA, bot: REX, chat: CHAT, said: "Tuesday.", key: "t2" }, 9)
		if (read) {
			for (const notice of board.notices.inbox(BEA).entries) {
				board.notices.mark(notice.id, "read", person(BEA, 10))
			}
		}
	})

describe("an inbox row's count", () => {
	it("says how many are new while the notice is unread", async () => {
		const { layer } = twiceEach(false)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheInbox, {})
			yield* page.expect(Locator.text("Ada mentioned you · 2 new")).toExist()
			yield* page.expect(Locator.text("Tuesday. · 2 new")).toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("says nothing of a count once the notice is read", async () => {
		const { layer } = twiceEach(true)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheInbox, {})
			yield* page.expect(Locator.text("Ada mentioned you")).toExist()
			yield* page.expect(Locator.text("Tuesday.")).toExist()
			yield* page.expect(Locator.text("Ada mentioned you · 2 new")).toBeAbsent()
			yield* page.expect(Locator.text("Tuesday. · 2 new")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})
