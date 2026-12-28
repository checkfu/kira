import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { Locator } from "effect/ui/testing"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { describe, it } from "vitest"
import type { HomeType } from "@kira/board/Messages"
import { LiveIssues } from "../src/LiveIssues.ts"
import { NowProvider } from "../src/Now.ts"
import { ThreadPanel } from "../src/ThreadPanel.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A channel reads as a conversation: a person's messages in a row, a few minutes apart, read as
// one under their name, and a line marks where each day begins.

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

const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE
const ADA = "ada@example.com"
const bea = (at: number) => person(BEA, at)

describe("a channel's messages", () => {
	it("names the member who spoke when two members share a name", async () => {
		const { layer } = world((board) => {
			board.people.invite(ADA, bea(1))
			board.people.join(ADA, "Bea", person(ADA, 2))
			board.channels.create({ id: "c1", title: "general" }, bea(3), "c1")
			board.messages.post(
				{ id: "m1", homeType: "channel", home: "c1", body: "Handoff" },
				person(ADA, DAY),
				"m1",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage("channel", "c1"), {})
			const author = `Bea (${ADA})`
			yield* page.expect(Locator.text(author)).toExist()
			yield* page.expect(HtmlLocator.role("article", { name: `${author}'s message` })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
	it("read as one under a name while one person goes on, and a line marks each day", async () => {
		const { layer } = world((board) => {
			board.people.invite(ADA, bea(1))
			board.people.join(ADA, "Ada", person(ADA, 2))
			board.channels.create({ id: "c1", title: "general" }, bea(3), "c1")
			const say = (id: string, by: string, at: number, body: string) =>
				board.messages.post({ id, homeType: "channel", home: "c1", body }, person(by, at), id)
			say("m1", BEA, DAY + 10 * MINUTE, "Morning")
			say("m2", BEA, 2 * DAY + 10 * MINUTE, "Shipping today")
			say("m3", BEA, 2 * DAY + 11 * MINUTE, "after lunch")
			say("m4", ADA, 2 * DAY + 12 * MINUTE, "Sounds good")
			say("m5", BEA, 2 * DAY + 13 * MINUTE, "Great")
			say("m6", BEA, 2 * DAY + 30 * MINUTE, "Done")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage("channel", "c1"), {})
			yield* page.expect(Locator.text("Done")).toExist()
			// two days, two lines
			yield* page.expect(HtmlLocator.role("separator")).toHaveCount(2)
			// "after lunch" follows "Shipping today": one head for the two; Ada's answer and the
			// messages after it, and one said much later, each have their own
			yield* page.expect(HtmlLocator.role("img", { name: "Bea" })).toHaveCount(4)
			yield* page.expect(HtmlLocator.role("img", { name: "Ada" })).toHaveCount(1)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
