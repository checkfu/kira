import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { TestClock } from "effect/testing"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { ToastProvider } from "effect/ui/kit"
import { Locator, TestHost } from "effect/ui/testing"
import { describe, it } from "vitest"
import { LiveIssues } from "../src/LiveIssues.ts"
import { NowProvider } from "../src/Now.ts"
import { codeFromMessageHref } from "../src/routes.ts"
import { ThreadPanel } from "../src/ThreadPanel.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A channel's thread on a real board in memory: a message that a Code session was
// asked for in shows that session under itself, as it stands now.

const STUDIO = `machine_${"a".repeat(32)}`

/** A channel's thread as the shell draws it, beside what listens for the pulse. */
const General = Html.component({
	name: "General",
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
								h.div.children(
									LiveIssues(h, { key: "live" }),
									ThreadPanel(h, {
										key: "thread",
										props: { homeType: "channel", home: "c1", archived: false },
									}),
								),
						}),
				}),
		}),
})

const started = HtmlLocator.role("group", { name: "Sessions started here" })

describe("a thread", () => {
	it("shows under a message the session asked for in it, and how it stands as that changes", async () => {
		const { board, layer, pulse } = world(
			(board) => {
				const bea = person(BEA, 2)
				board.channels.create({ id: "c1", title: "general" }, bea, "c1")
				board.messages.post(
					{ id: "m1", homeType: "channel", home: "c1", body: "Someone fix the login bug" },
					bea,
					"m1",
				)
				board.messages.post(
					{ id: "m2", homeType: "channel", home: "c1", body: "Lunch?" },
					bea,
					"m2",
				)
				board.machines.connect({ id: STUDIO, name: "Studio" }, bea)
				board.code.start(
					{ id: "s1", title: "Fix login", machine: STUDIO, harness: "claude-code" },
					person(BEA, 3),
					"k1",
					"m1",
				)
			},
			[STUDIO],
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(General, {})
			yield* page.expect(Locator.text("Lunch?")).toExist()
			// one message was asked in, so one group: the other message has none
			yield* page.expect(started).toHaveCount(1)
			yield* page.expect(Locator.inside(started, Locator.text("Fix login"))).toExist()
			yield* page.expect(Locator.inside(started, Locator.text("starting"))).toExist()
			// its machine places it and says it is at work: the chip follows on the pulse
			board.code.placed("s1", "t7", person(BEA, 4), "p1")
			board.code.told("s1", "working", person(BEA, 5), 5)
			yield* pulse
			yield* TestHost.settle
			yield* TestClock.adjust("2 seconds")
			yield* page.expect(Locator.inside(started, Locator.text("working"))).toExist()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	it("offers to start a session from a message that stands, by its address", async () => {
		const { layer } = world((board) => {
			const bea = person(BEA, 2)
			board.channels.create({ id: "c1", title: "general" }, bea, "c1")
			board.messages.post(
				{ id: "m1", homeType: "channel", home: "c1", body: "Someone fix the login bug" },
				bea,
				"m1",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(General, {})
			yield* page
				.expect(HtmlLocator.role("link", { name: "Start a session" }))
				.toHaveAttribute("href", codeFromMessageHref("m1"))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
