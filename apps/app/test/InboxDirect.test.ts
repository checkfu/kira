import type { Board } from "@kira/board/Board"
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

// SEEN: Sam wrote to Bea in their direct conversation, and her inbox said nothing of it: the board
// keeps no cause for what is said in chat. A direct conversation is one conversation, and a
// channel's mention and a thread's reply are chat's to count — the list itself says so where it
// would say what it holds.

const SAM = "sam@example.com"
const OURS = `channel_${"a".repeat(32)}`

/** Sam here, and the conversation Sam started with Bea. */
const withSam = (board: Board) => {
	board.people.invite(SAM, person(BEA, 1))
	board.people.join(SAM, "Sam", person(SAM, 1))
	board.channels.start({ id: OURS, with: [BEA] }, person(SAM, 3), "d1")
}

/** Bea's inbox, as the board holds it: the rows the list would show. */
const inboxOf = (board: Board) => board.notices.inbox(BEA).entries

const TheInbox = Html.component({
	name: "TheInbox",
	props: Schema.Struct({}),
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
							view: () => InboxNotices(h, { key: "inbox", props: { open: null } }),
						}),
				}),
		}),
})

/** What the list says where a row would be. */
const NOTHING = Locator.text("Nothing is waiting on you")
const CHAT_COUNTS = Locator.text("Chat has its own counts.", { exact: false })

describe("what is said in chat, and the inbox", () => {
	it("lists nothing for a direct message: no cause to keep, and the empty words say where chat counts", async () => {
		const { board, layer } = world((board) => {
			withSam(board)
			board.messages.post(
				{ id: "m1", homeType: "channel", home: OURS, body: "Lunch at noon?" },
				person(SAM, 4),
				"m1",
			)
		})
		assert.deepStrictEqual(inboxOf(board), [])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheInbox, {})
			yield* page.expect(NOTHING).toExist()
			yield* page.expect(CHAT_COUNTS).toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("lists nothing for a reply in a direct conversation's thread", async () => {
		const { board } = world((board) => {
			withSam(board)
			board.messages.post(
				{ id: "m1", homeType: "channel", home: OURS, body: "Lunch at noon?" },
				person(SAM, 4),
				"m1",
			)
			board.messages.post(
				{
					id: "m2",
					homeType: "channel",
					home: OURS,
					parent: "m1",
					body: "Or one, if later suits.",
				},
				person(SAM, 5),
				"m2",
			)
		})
		assert.deepStrictEqual(inboxOf(board), [])
	})

	it("lists nothing for a channel's mention", async () => {
		const { board } = world((board) => {
			withSam(board)
			board.channels.create({ id: "c1", title: "general" }, person(SAM, 2), "c1")
			board.messages.post(
				{ id: "m1", homeType: "channel", home: "c1", body: `@${BEA} can you look?` },
				person(SAM, 4),
				"m1",
			)
		})
		assert.deepStrictEqual(inboxOf(board), [])
	})

	it("lists nothing for a reply in a channel's thread", async () => {
		const { board } = world((board) => {
			withSam(board)
			board.channels.create({ id: "c1", title: "general" }, person(BEA, 2), "c1")
			board.messages.post(
				{ id: "m1", homeType: "channel", home: "c1", body: "Who has the keys?" },
				person(BEA, 4),
				"m1",
			)
			board.messages.post(
				{ id: "m2", homeType: "channel", home: "c1", parent: "m1", body: "I do." },
				person(SAM, 5),
				"m2",
			)
		})
		assert.deepStrictEqual(inboxOf(board), [])
	})
})
