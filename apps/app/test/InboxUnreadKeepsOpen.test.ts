import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { InboxPage } from "../src/InboxPage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN on the stage: in the Unread view, opening a notice read it, and its row left the list at
// once while its page stood open beside it; nothing in the list said what was open, and j went on
// from the top. The open notice keeps its row in Unread, marked as the open one.

const ADA = "ada@example.com"

const TheInbox = (open: string) =>
	Html.component({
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
								view: () => InboxPage(h, { key: "inbox", props: { shows: "all", open } }),
							}),
					}),
			}),
	})

/** Ada names Bea in two channels; Bea has opened the first, so it is read. */
const seeded = () =>
	world((board) => {
		board.people.invite(ADA, person(BEA, 2))
		board.people.join(ADA, "Ada", person(ADA, 2))
		board.channels.create({ id: "c1", title: "general" }, person(BEA, 2), "c1")
		board.channels.create({ id: "c2", title: "launch" }, person(BEA, 2), "c2")
		board.messages.post(
			{ id: "m1", homeType: "channel", home: "c1", body: `@${BEA} one` },
			person(ADA, 3),
			"m1",
		)
		board.messages.post(
			{ id: "m2", homeType: "channel", home: "c2", body: `@${BEA} two` },
			person(ADA, 4),
			"m2",
		)
		const opened = board.notices.inbox(BEA).entries.find((entry) => entry.subject === "c1")
		board.notices.mark(opened?.id ?? 0, "read", person(BEA, 5))
	})

const views = HtmlLocator.role("radiogroup", { name: "Inbox views" })

describe("the Unread view", () => {
	it("keeps the open notice's row, read as it now is, beside the unread ones", async () => {
		const { board, layer } = seeded()
		const open = board.notices.inbox(BEA).entries.find((entry) => entry.subject === "c1")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheInbox(String(open?.id)), {})
			yield* page.click(Locator.inside(views, HtmlLocator.role("radio", { name: /^Unread/u })))
			yield* page.expect(HtmlLocator.role("link", { name: /launch/u })).toExist()
			yield* page.expect(HtmlLocator.role("link", { name: /general/u })).toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	// SEEN on the stage: with every notice read, Unread said "Nothing needs you. Mentions,
	// assignments and replies on what you follow show here.", the words for an inbox with nothing in
	// it, though Everything listed seven. Unread says that nothing is unread.
	it("with nothing unread says so, not that the inbox is empty", async () => {
		const { board, layer } = seeded()
		for (const entry of board.notices.inbox(BEA).entries) {
			board.notices.mark(entry.id, "read", person(BEA, 6))
		}
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheInbox("none"), {})
			yield* page.click(Locator.inside(views, HtmlLocator.role("radio", { name: /^Unread/u })))
			yield* page.expect(Locator.text("Nothing unread.")).toExist()
			yield* page.expect(Locator.text("Nothing needs you")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})
