import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Command, Component } from "effect/ui"
import { Html } from "effect/ui/html"
import { HtmlPlay, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { InboxCount, InboxDot, InboxDotMessage } from "../src/InboxCount.ts"
import { PlaySessionSound, ShowBrowserNotice } from "../src/Kira.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN by a tester on live: the rail's Inbox kept its dot after every notice had been read, while
// two approvals waited. The badge now says how many rows the one list holds — read or not, of any
// kind: a notice, a command that waits on her yes, a conversation of her bot that waits — and
// shows nothing at 0.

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
			InboxCount(h, { key: "count", props: { which: "all" } }),
		),
})

const ADA = "ada@example.com"
const MAX = `agent_${"d".repeat(32)}`

/** The badge: the number the rail draws on its Inbox. */
const BADGE = (n: number) =>
	Locator.make(`the inbox badge ${n}`, (root) =>
		Locator.elements(root).filter(
			(node) => node.tag === "span" && node.attrs?.["aria-label"] === `${n} waiting on you`,
		),
	)
const NO_BADGE = Locator.make("no inbox badge", (root) =>
	Locator.elements(root).filter(
		(node) =>
			node.tag === "span" &&
			typeof node.attrs?.["aria-label"] === "string" &&
			node.attrs["aria-label"].endsWith("waiting on you"),
	),
)

/** Bea's workspace with one issue mention of hers and one command held for her yes. */
const seeded = () =>
	world((board) => {
		const bea = person(BEA, 2)
		board.people.invite(ADA, bea)
		board.people.join(ADA, "Ada", person(ADA, 2))
		board.issues.file({ id: "t", title: "Fix", status: "todo" }, bea, "t")
		board.messages.post(
			{ id: "m1", homeType: "issue", home: "t", body: `@${BEA} one` },
			person(ADA, 3),
			"m1",
		)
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

describe("the rail's inbox badge", () => {
	it("counts the rows the list holds, of every kind, read or not", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheRail, {})
			yield* page.expect(BADGE(2)).toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("is gone when nothing waits", async () => {
		const { layer } = world(() => {})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheRail, {})
			yield* page.expect(NO_BADGE).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})

describe("the browser notice for what newly waits", () => {
	// SEEN by reading: with a clean inbox when the tab opened, the first mention to come was taken
	// for one that was there already, and only the second was told. The rows are heard as a set of
	// ids now, so any kind that enters — a mention, a held command, a bot's conversation — is new.
	it("comes for the first row that enters a tab that opened with a clean inbox", () => {
		const { board } = world((made) => {
			made.people.invite(ADA, person(BEA, 2))
			made.people.join(ADA, "Ada", person(ADA, 2))
			made.issues.file({ id: "t", title: "Fix", status: "todo" }, person(BEA, 2), "t")
		})
		const clean = board.notices.inbox(BEA)
		board.messages.post(
			{ id: "m1", homeType: "issue", home: "t", body: `@${BEA} one` },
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
			body: "Ada mentioned you",
			tag: `kira-inbox-${entry.id}`,
		}).pipe(Command.map(() => Component.noop))
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(InboxDot, {}), (s) => {
					s.loaded("inbox", clean)
						.loaded("notify", { browser: true, sound: false })
						.loaded("people", board.people.list())
						.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
						.loaded("approvals", [])
						.loaded("connections", [])
						.loaded("bots", [])
						.loaded("named", [])
						.loaded("contacts", [])
						.loaded("hosted", [])
						.loaded("hostedShared", [])
						.loaded("groups", { groups: [] })
						.visibility(false)
						// what was here when it opened is heard, though it is nothing
						.subscription('inbox-rows:""', InboxDotMessage.Seen({ ids: [] }))
						.loaded("inbox", withMention)
						.subscription(
							`inbox-rows:${JSON.stringify(String(entry.id))}`,
							InboxDotMessage.Seen({ ids: [String(entry.id)] }),
						)
						.expectHas(told)
						.resolve(ShowBrowserNotice, false)
				}),
			),
		)
	})

	it("sounds, once the person turned it on, for the first row that enters a tab that opened with a clean inbox", () => {
		const { board } = world((made) => {
			made.people.invite(ADA, person(BEA, 2))
			made.people.join(ADA, "Ada", person(ADA, 2))
			made.issues.file({ id: "t", title: "Fix", status: "todo" }, person(BEA, 2), "t")
		})
		const clean = board.notices.inbox(BEA)
		board.messages.post(
			{ id: "m1", homeType: "issue", home: "t", body: `@${BEA} one` },
			person(ADA, 3),
			"m1",
		)
		const withMention = board.notices.inbox(BEA)
		const [entry] = withMention.entries
		if (entry === undefined) {
			throw new Error("no notice")
		}
		const played = PlaySessionSound.make({}).pipe(Command.asNoop)
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(InboxDot, {}), (s) => {
					s.loaded("inbox", clean)
						.loaded("notify", { browser: false, sound: true })
						.loaded("people", board.people.list())
						.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
						.loaded("approvals", [])
						.loaded("connections", [])
						.loaded("bots", [])
						.loaded("named", [])
						.loaded("contacts", [])
						.loaded("hosted", [])
						.loaded("hostedShared", [])
						.loaded("groups", { groups: [] })
						.visibility(false)
						// what was here when it opened is heard, though it is nothing
						.subscription('inbox-rows:""', InboxDotMessage.Seen({ ids: [] }))
						.loaded("inbox", withMention)
						.subscription(
							`inbox-rows:${JSON.stringify(String(entry.id))}`,
							InboxDotMessage.Seen({ ids: [String(entry.id)] }),
						)
						.expectHas(played)
						.resolve(PlaySessionSound, Component.noop)
				}),
			),
		)
	})
})
