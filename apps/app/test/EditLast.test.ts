import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { Locator, TestHost } from "effect/ui/testing"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { describe, it } from "vitest"
import type { HomeType } from "@kira/board/Messages"
import { LiveIssues } from "../src/LiveIssues.ts"
import { NowProvider } from "../src/Now.ts"
import { ThreadPanel } from "../src/ThreadPanel.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// ↑ in an empty message box opens the last thing I said there for editing, as the Edit button
// does; someone else's messages are passed over.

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

const ADA = "ada@example.com"

describe("↑ in an empty message box", () => {
	it("edits the last message I said in the channel", async () => {
		const { layer } = world((board) => {
			board.people.invite(ADA, person(BEA, 1))
			board.people.join(ADA, "Ada", person(ADA, 2))
			board.channels.create({ id: "c1", title: "general" }, person(BEA, 3), "c1")
			const say = (id: string, by: string, at: number, body: string) =>
				board.messages.post({ id, homeType: "channel", home: "c1", body }, person(by, at), id)
			say("m1", BEA, 10, "First of mine")
			say("m2", BEA, 11, "Last of mine")
			say("m3", ADA, 12, "Ada after")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage("channel", "c1"), {})
			const box = HtmlLocator.role("combobox", { name: "Message the channel" })
			yield* page.expect(Locator.text("Ada after")).toExist()
			yield* page.keydown(box, "ArrowUp")
			yield* page.expect(HtmlLocator.label("Message")).toHaveValue("Last of mine")
			// Enter saves what was typed; the box closes on the new words
			yield* page.type(HtmlLocator.label("Message"), "Last of mine, fixed")
			yield* page.keydown(HtmlLocator.label("Message"), "Enter")
			yield* TestHost.settle
			yield* page.expect(Locator.text("Last of mine, fixed")).toExist()
			yield* page.expect(HtmlLocator.label("Message")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("does nothing while the box has words in it", async () => {
		const { layer } = world((board) => {
			board.channels.create({ id: "c1", title: "general" }, person(BEA, 3), "c1")
			board.messages.post(
				{ id: "m1", homeType: "channel", home: "c1", body: "Mine" },
				person(BEA, 10),
				"m1",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage("channel", "c1"), {})
			const box = HtmlLocator.role("combobox", { name: "Message the channel" })
			yield* page.expect(Locator.text("Mine")).toExist()
			yield* page.type(box, "half a thought")
			yield* page.keydown(box, "ArrowUp")
			yield* page.expectIgnored()
			yield* page.expect(HtmlLocator.label("Message")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
