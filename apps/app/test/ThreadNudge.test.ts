import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { TestClock } from "effect/testing"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { Locator, TestHost } from "effect/ui/testing"
import { HtmlPlay } from "effect/ui/html/testing"
import { assert, describe, it } from "vitest"
import type { HomeType } from "@kira/board/Messages"
import { ChannelPages } from "../src/Kira.ts"
import { LiveIssues } from "../src/LiveIssues.ts"
import { NowProvider } from "../src/Now.ts"
import { ThreadPanel } from "../src/ThreadPanel.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A message someone else saves in a thread this page has open shows at once: the workspace
// nudges the pages on its home, and the thread reads again then, not at the pulse's paced
// reading of everything.

const ADA = "ada@example.com"

/** A thread as the shell draws it, beside what listens for the pulse. */
const stage = (homeType: HomeType, home: string) =>
	Html.component({
		name: "Stage",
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
										ThreadPanel(h, { key: "thread", props: { homeType, home, archived: false } }),
									),
							}),
					}),
			}),
	})

const made = () =>
	world((board) => {
		const bea = person(BEA, 2)
		board.people.invite(ADA, bea)
		board.people.join(ADA, "Ada", person(ADA, 2))
		board.channels.create({ id: "c1", title: "general" }, bea, "c1")
		board.channels.create({ id: "c2", title: "random" }, bea, "c2")
		board.projects.create({ id: "p1", title: "Launch" }, bea, "p1")
		board.messages.post({ id: "m1", homeType: "channel", home: "c1", body: "Lunch?" }, bea, "m1")
	})

describe("a thread someone else writes in", () => {
	it("shows their message when the workspace nudges it, before any pulse", async () => {
		const { board, layer, nudge, seated } = made()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage("channel", "c1"), {})
			yield* page.expect(Locator.text("Lunch?")).toExist()
			// the page sits on the channel's thread, so the workspace knows to nudge it
			assert.include(seated, "c1")
			board.messages.post(
				{ id: "m2", homeType: "channel", home: "c1", body: "Shipping Friday" },
				person(ADA, 3),
				"m2",
			)
			// a nudge for another thread reads nothing here
			yield* nudge("c2")
			yield* TestHost.settle
			yield* page.expect(Locator.text("Shipping Friday")).toBeAbsent()
			// no pulse and no time passing: the nudge alone brings it
			yield* nudge("c1")
			yield* TestHost.settle
			yield* page.expect(Locator.text("Shipping Friday")).toExist()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	it("finishes the first channel read and catches up from the opening pulse alone", async () => {
		const { board, layer } = made()
		let reads = 0
		const slow = ChannelPages.toLayer(
			Effect.map(
				ChannelPages,
				(read) => (args, cursor) =>
					Effect.flatMap(read(args, cursor), (page) => {
						reads += 1
						return Effect.delay(Effect.succeed(page), "2 seconds")
					}),
			),
		).pipe(Layer.provide(layer))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage("channel", "c1"), {})
			assert.strictEqual(reads, 1)
			board.messages.post(
				{ id: "m2", homeType: "channel", home: "c1", body: "After the read" },
				person(ADA, 3),
				"m2",
			)
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			yield* page.expect(Locator.text("Lunch?")).toExist()
			yield* page.expect(Locator.text("After the read")).toBeAbsent()
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			yield* page.expect(Locator.text("After the read")).toExist()
			assert.strictEqual(reads, 2)
		}).pipe(Effect.scoped, Effect.provide([layer, slow, TestClock.layer()]), Effect.runPromise)
	})

	// SEEN: opened while 80 messages came in, a channel stayed blank for over eight seconds. Each
	// nudge began its first read again, and a read slower than they came never ended
	it("shows its messages while nudges come faster than it can be read, then the last one's", async () => {
		const { board, layer, nudge } = made()
		const asked = { count: 0 }
		// the board's own read, two seconds slow
		const slow = ChannelPages.toLayer(
			Effect.map(ChannelPages, (read) => (args, cursor) => {
				asked.count += 1
				return Effect.delay(read(args, cursor), "2 seconds")
			}),
		).pipe(Layer.provide(layer))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage("channel", "c1"), {})
			for (let n = 0; n < 5; n++) {
				yield* nudge("c1")
				yield* TestClock.adjust("500 millis")
				yield* TestHost.settle
			}
			yield* page.expect(Locator.text("Lunch?")).toExist()
			board.messages.post(
				{ id: "m9", homeType: "channel", home: "c1", body: "The last one" },
				person(ADA, 9),
				"m9",
			)
			yield* nudge("c1")
			yield* TestClock.adjust("4 seconds")
			yield* TestHost.settle
			yield* page.expect(Locator.text("The last one")).toExist()
			// the first read, then one for all that came during it, and one for what came during that
			assert.isAtMost(asked.count, 3)
		}).pipe(Effect.scoped, Effect.provide([layer, slow, TestClock.layer()]), Effect.runPromise)
	})

	it("in a project's thread too", async () => {
		const { board, layer, nudge, seated } = made()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage("project", "p1"), {})
			assert.include(seated, "p1")
			board.messages.post(
				{ id: "m3", homeType: "project", home: "p1", body: "On track" },
				person(ADA, 3),
				"m3",
			)
			yield* nudge("p1")
			yield* TestHost.settle
			yield* page.expect(Locator.text("On track")).toExist()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	it("an issue's thread takes no seat: the workspace nudges nobody there", async () => {
		const { board, layer, seated } = made()
		board.issues.file({ id: "i1", title: "Fix login" }, person(BEA, 2), "i1")
		await Effect.gen(function* () {
			yield* HtmlPlay.make(stage("issue", "i1"), {})
			yield* TestHost.settle
			assert.notInclude(seated, "i1")
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})
})
