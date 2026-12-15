import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Command, Component } from "effect/ui"
import { Html } from "effect/ui/html"
import { HtmlPlay, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { InboxCount, InboxDot, InboxDotMessage } from "../src/InboxCount.ts"
import { whatHappened } from "../src/InboxNotices.ts"
import { ShowBrowserNotice } from "../src/Kira.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN by a tester on live: the rail's Inbox kept its dot after every notice had been read, while
// two approvals waited. The dot says something unread is there; what waits for a yes is counted
// on its own, beside Approvals.

const TheRail = Html.component({
	name: "TheRail",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		h.div.children(
			InboxDot(h, { key: "dot" }),
			InboxCount(h, { key: "approvals", props: { which: "approvals" } }),
		),
})

const ADA = "ada@example.com"
const MAX = `agent_${"d".repeat(32)}`

/** The dot: the span the rail draws on its Inbox while it shows. */
const DOT = Locator.make("the inbox dot", (root) =>
	Locator.elements(root).filter(
		(node) => node.tag === "span" && node.attrs?.["aria-hidden"] === "true",
	),
)
const WAITING = Locator.make("the approvals count", (root) =>
	Locator.elements(root).filter((node) => node.attrs?.["aria-label"] === "1 waiting"),
)

/** Bea's workspace with one approval waiting for her yes and one mention, read or not. */
const seeded = (read: boolean) =>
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
		const [notice] = board.notices.inbox(BEA).entries
		if (read && notice !== undefined) {
			board.notices.mark(notice.id, "read", person(BEA, 4))
		}
		board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, bea, null)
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

describe("the rail's inbox dot", () => {
	it("is gone once every notice is read, while an approval waits and is counted on its own", async () => {
		const { layer } = seeded(true)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheRail, {})
			yield* page.expect(WAITING).toExist()
			yield* page.expect(DOT).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("shows while a notice is unread", async () => {
		const { layer } = seeded(false)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheRail, {})
			yield* page.expect(DOT).toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})

describe("the browser notice for what needs you", () => {
	// SEEN by reading: with no unread mention when the tab opened, the first one to come was taken for one
	// that was there already, and only the second was told
	it("comes for the first mention that arrives in a tab that opened with a clean inbox", () => {
		const { board } = world((made) => {
			made.people.invite(ADA, person(BEA, 2))
			made.people.join(ADA, "Ada", person(ADA, 2))
			made.channels.create({ id: "c1", title: "general" }, person(BEA, 2), "c1")
		})
		const clean = board.notices.inbox(BEA)
		board.messages.post(
			{ id: "m1", homeType: "channel", home: "c1", body: `@${BEA} one` },
			person(ADA, 3),
			"m1",
		)
		const withMention = board.notices.inbox(BEA)
		const [entry] = withMention.entries
		if (entry === undefined) {
			throw new Error("no notice")
		}
		const told = ShowBrowserNotice.make({
			title: entry.title,
			body: whatHappened(entry, "Ada"),
			tag: `kira-notice-${entry.id}`,
		}).pipe(Command.map(() => Component.noop))
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(InboxDot, {}), (s) => {
					s.loaded("inbox", clean)
						.loaded("notify", { browser: true, sound: false })
						.loaded("people", board.people.list())
						.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
						.visibility(false)
						// what was here when it opened is heard, though it is nothing
						.subscription("newest-notice:0,0", InboxDotMessage.Newest({ id: 0, at: 0 }))
						.loaded("inbox", withMention)
						.subscription(
							`newest-notice:${entry.id},${entry.at}`,
							InboxDotMessage.Newest({ id: entry.id, at: entry.at }),
						)
						.expectHas(told)
						.resolve(ShowBrowserNotice, false)
				}),
			),
		)
	})
})
