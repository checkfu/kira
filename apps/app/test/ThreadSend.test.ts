import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { ToastProvider } from "effect/ui/kit"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { LiveIssues } from "../src/LiveIssues.ts"
import { NowProvider } from "../src/Now.ts"
import { ThreadPanel } from "../src/ThreadPanel.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A message sent from a thread is in one state at a time: on its way, refused with why, or in
// the thread. These follow one through each, on a real board in memory.

/** A project's thread as the shell draws it, beside what listens for the pulse. */
const Stage = Html.component({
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
									ThreadPanel(h, {
										key: "thread",
										props: { homeType: "project", home: "p1", archived: false },
									}),
								),
						}),
				}),
		}),
})

const made = () =>
	world((board) => {
		const bea = person(BEA, 2)
		board.projects.create({ id: "p1", title: "Launch" }, bea, "p1")
		board.messages.post({ id: "m1", homeType: "project", home: "p1", body: "Ship it?" }, bea, "m1")
	})

const box = Locator.inside(HtmlLocator.label("Leave a comment"), Locator.tag("textarea"))
const said = (board: ReturnType<typeof made>["board"]) =>
	board.messages.thread("project", "p1").map((message) => message.body)

describe("a message sent from a thread", () => {
	// SEEN with a screen reader: an issue's comment box showed "Leave a comment…" and was heard as
	// "Leave a comment". Its name is the words it shows
	it("a record's comment box is named for what it shows", async () => {
		const { layer } = made()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.expect(Locator.text("Ship it?")).toExist()
			yield* page
				.expect(
					Locator.tag("textarea").pipe(
						Locator.and(Locator.attr("placeholder", "Leave a comment…")),
					),
				)
				.toExist()
			yield* page.expect(HtmlLocator.role("combobox", { name: "Leave a comment" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("refused, says why and keeps what was typed; sent again and taken, the why is gone", async () => {
		const { board, layer } = made()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.expect(Locator.text("Ship it?")).toExist()
			// the project is archived behind the page's back: the board refuses the message
			board.projects.edit("p1", "archived", false, true, person(BEA, 3), "a1")
			yield* page.type(box, "Friday")
			yield* page.keydown(box, "Enter")
			yield* TestHost.settle
			yield* page
				.expect(HtmlLocator.role("alert"))
				.toHaveText("There is no project like that to post in.")
			yield* page.expect(box).toHaveValue("Friday")
			assert.deepStrictEqual(said(board), ["Ship it?"])
			// restored, the same words go: the refusal leaves with the next send
			board.projects.edit("p1", "archived", true, false, person(BEA, 4), "r1")
			yield* page.keydown(box, "Enter")
			yield* TestHost.settle
			yield* page.expect(HtmlLocator.role("alert")).toBeAbsent()
			yield* page.expect(box).toHaveValue("")
			assert.deepStrictEqual(said(board), ["Ship it?", "Friday"])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("a reply taken ends the reply: the composer is the thread's own again", async () => {
		const { board, layer } = made()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.click(HtmlLocator.role("button", { name: "Reply" }))
			const reply = Locator.inside(HtmlLocator.label("Write a reply"), Locator.tag("textarea"))
			yield* page.type(reply, "Yes")
			yield* page.keydown(reply, "Enter")
			yield* TestHost.settle
			yield* page.expect(HtmlLocator.label("Write a reply")).toBeAbsent()
			yield* page.expect(HtmlLocator.label("Leave a comment")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const replies = board.messages.thread("project", "p1").filter((m) => m.parent === "m1")
		assert.deepStrictEqual(
			replies.map((m) => m.body),
			["Yes"],
		)
	})
})
