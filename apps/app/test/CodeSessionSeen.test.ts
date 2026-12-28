import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { TestClock } from "effect/testing"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay, HtmlScene } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { CodeSessionSeen, CodeSessionSeenMessage } from "../src/CodeSessionSeen.ts"
import { InboxDot } from "../src/InboxCount.ts"
import { MarkNotice } from "../src/Kira.ts"
import { LiveIssues } from "../src/LiveIssues.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A session tells its person each time it waits on them. With its page in front of them they have
// seen it: the notice is read as it comes, and their inbox does not fill with waits they watched.

const ID = "code_h1"

/** The read, with what comes back from it left aside: a scene matches it by its arguments. */
const marked = Command.match({ onSuccess: () => "read", onFailure: () => "failed" })

/** What a session's page mounts, beside what listens for the board's pulse. */
const Stage = Html.component({
	name: "Stage",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		h.div.children(
			LiveIssues(h, { key: "live" }),
			CodeSessionSeen(h, { key: "seen", props: { id: ID } }),
		),
})

/** Bea's session, waiting on her answer after working: the one thing a session tells her in the inbox. */
const rested = () =>
	world((board) => {
		const bea = person(BEA, 2)
		board.code.host({ id: ID, title: "Fix login", prompt: "Fix it" }, bea, "k1")
		board.code.attach(ID, "run_1", bea, "k2")
		board.code.stood(ID, "working", 3)
		board.code.stood(ID, "waiting", 4)
		// another of hers, which this page is not: its notice is not this page's to read
		board.code.host({ id: "code_h2", title: "Other", prompt: "Go" }, bea, "k3")
		board.code.attach("code_h2", "run_2", bea, "k4")
		board.code.stood("code_h2", "waiting", 5)
	})

describe("a session's page in front of its person", () => {
	it("does not bring back a limit notice dismissed on another device", async () => {
		const { board, layer } = world((made) => {
			const bea = person(BEA, 2)
			made.code.host(
				{ id: ID, title: "Fix login", prompt: "Fix it", spendLimit: 5_000_000 },
				bea,
				"k1",
			)
			made.spendLimits.told(ID, 5_000_000, 3)
			made.code.attach(ID, "run_1", person(BEA, 3), "k2")
			made.code.stood(ID, "working", 4)
			made.code.stood(ID, "idle", 100, "host", { stop: "reached", at: 100 })
		})
		const LaptopMessage = UiSchema.TaggedEnum({ Open: {} })
		const Laptop = Html.component({
			name: "Laptop",
			model: Schema.Struct({ open: Schema.Boolean }),
			message: LaptopMessage,
		}).make({
			init: () => ({ open: false }),
			update: ($) => $.evolve({ open: true }),
			view: (h, model) =>
				h.div.children(
					InboxDot(h, { key: "dot" }),
					h.button.on("click", LaptopMessage.Open()).children("Open session"),
					model.open && CodeSessionSeen(h, { key: "seen", props: { id: ID } }),
				),
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Laptop, {})
			yield* TestHost.settle
			const [notice] = board.notices.inbox(BEA).entries
			assert.isDefined(notice)
			assert.isFalse(notice.asks)
			board.notices.mark(notice.id, "done", person(BEA, 101))
			assert.isEmpty(board.notices.inbox(BEA).entries)
			yield* page.click(HtmlLocator.role("button", { name: "Open session" }))
			yield* TestHost.settle
			assert.isEmpty(board.notices.inbox(BEA).entries)
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("reads what the session told them, and each new wait as it comes; never another session's", async () => {
		const { board, layer, pulse } = rested()
		const states = () =>
			board.notices
				.inbox(BEA)
				.entries.toSorted((a, b) => a.subject.localeCompare(b.subject))
				// its state only: how many are new is counted from the read mark, on the board's clock (Notices.test.ts)
				.map((entry) => [entry.subject, entry.state])
		assert.deepStrictEqual(states(), [
			[ID, "unread"],
			["code_h2", "unread"],
		])
		await Effect.gen(function* () {
			yield* HtmlPlay.make(Stage, {})
			yield* TestHost.settle
			assert.deepStrictEqual(states(), [
				[ID, "read"],
				["code_h2", "unread"],
			])
			// she says something, it works and waits on her again: told anew, and read again
			board.code.stood(ID, "working", 6)
			board.code.stood(ID, "waiting", 7)
			assert.deepStrictEqual(states()[0], [ID, "unread"])
			yield* pulse
			yield* TestHost.settle
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			assert.deepStrictEqual(states(), [
				[ID, "read"],
				["code_h2", "unread"],
			])
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	it("leaves it unread while the tab is behind another, and reads it when they come back", () => {
		const { board } = rested()
		const inbox = board.notices.inbox(BEA)
		const mine = inbox.entries.find((entry) => entry.subject === ID)
		const notice = mine?.id ?? 0
		// the watch is for this notice as it was last told
		const watch = `session-notice:${notice},${mine?.at},${mine?.cause}`
		const told = CodeSessionSeenMessage.Told({ notice, cause: mine?.cause })
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(CodeSessionSeen, { id: ID }), (s) => {
					s.loaded("inbox", inbox).visibility(false)
					// behind another tab nothing watches for the notice: it stays unread
					assert.throws(() => s.subscription(watch, told), /inactive/u)
					s.visibility(true)
						.subscription(watch, told)
						.expectHas(
							MarkNotice.make({ id: notice, state: "read", seen: mine?.cause }).pipe(marked),
						)
						.resolve(MarkNotice, undefined)
				}),
			),
		)
	})
})
