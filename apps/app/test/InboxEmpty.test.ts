import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { INBOX_NEXT, inboxNextHref } from "../src/EmptyNext.ts"
import { InboxNotices } from "../src/InboxNotices.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN by a tester on live: the Inbox said "Nothing needs you" right under two approval cards
// waiting for a yes. Something does need them: a waiting command is a row of the list, and the empty
// words show only when the list has no row.

const TheInbox = Html.component({
	name: "TheInbox",
	props: Schema.Struct({ shows: Schema.Literals(["all", "mentions", "assigned", "approvals"]) }),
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
							view: () =>
								InboxNotices(h, { key: "inbox", props: { shows: h.props.shows, open: null } }),
						}),
				}),
		}),
})

const MAX = `agent_${"d".repeat(32)}`
const NOTHING = Locator.text("Nothing needs you")
/** the list's own words for an empty inbox, said when the page passes none */
const CAUGHT_UP = Locator.text("You're all caught up.")
const HELD = HtmlLocator.role("link", { name: /Archive an issue: KIR-1/u })

/** Bea's workspace with no notice; with `waiting`, a bot's command held for her yes. */
const seeded = (waiting: boolean) =>
	world((board) => {
		if (!waiting) {
			return
		}
		board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, person(BEA, 2), null)
		board.approvals.ask(
			{
				id: "appr_1",
				bot: MAX,
				for: BEA,
				day: new Date().toISOString().slice(0, 10),
				why: "It archives an issue.",
				held: { command: "IssueArchive", input: JSON.stringify({ issue: "KIR-1" }), key: "k1" },
				shown: "IssueArchive\nissue: KIR-1",
			},
			Date.now(),
		)
	})

describe("the inbox's empty words", () => {
	it("are absent while an approval waits and no row is listed", async () => {
		const { layer } = seeded(true)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheInbox, { shows: "all" })
			yield* page.expect(HELD).toExist()
			yield* page.expect(NOTHING).toBeAbsent()
			yield* page.expect(CAUGHT_UP).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("show when no approval waits and no row is listed, with the one place what lands here begins", async () => {
		const { layer } = seeded(false)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheInbox, { shows: "all" })
			yield* page.expect(NOTHING).toExist()
			// SEEN by a newcomer on an empty workspace: nothing on the page to press
			yield* page
				.expect(HtmlLocator.role("link", { name: INBOX_NEXT }))
				.toHaveAttribute("href", inboxNextHref())
			// an approval begins in a bot, not in an issue: that tab says where else, and sends nowhere
			const approvals = yield* HtmlPlay.make(TheInbox, { shows: "approvals" })
			yield* approvals.expect(HtmlLocator.role("link", { name: INBOX_NEXT })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("show on Mentions with an approval waiting: that list holds no command", async () => {
		const { layer } = seeded(true)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheInbox, { shows: "mentions" })
			yield* page.expect(HELD).toBeAbsent()
			yield* page.expect(Locator.text("No mentions")).toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	// SEEN by a tester: All said its empty words in the kit's empty state, centred under a drawing,
	// while Approvals said its own in a grey line at the top, and Mentions and Assigned borrowed
	// All's words. Each tab says its own words, in the one shape.
	it("on Approvals with none waiting, say where else a yes may wait, in the same shape", async () => {
		const { layer } = seeded(false)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheInbox, { shows: "approvals" })
			// the kit's empty state: a title, and a hint under it
			yield* page.expect(Locator.text("Nothing waits for approval", { exact: true })).toExist()
			yield* page
				.expect(
					Locator.text(
						"A command a bot sends that is too big to run by itself shows here. A coding session that asks first waits in Code, under Needs you.",
					),
				)
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	for (const [shows, title] of [
		["all", "Nothing needs you"],
		["mentions", "No mentions"],
		["assigned", "Nothing assigned to you"],
	] as const) {
		it(`on ${shows}, say its own words in the same shape`, async () => {
			const { layer } = seeded(false)
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(TheInbox, { shows })
				yield* page.expect(Locator.text(title, { exact: true })).toExist()
			}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
		})
	}
})
