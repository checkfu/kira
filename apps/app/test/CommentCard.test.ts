import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { IssuePage } from "../src/IssuePage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN 2026-12-18: a comment on an issue was bare words under its author's line. It is a card:
// its author, time and words, and under them a row to reply, which opens the reply box.

const TheIssue = Html.component({
	name: "TheIssue",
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
						Toaster(h, { children: [IssuePage(h, { key: "page", props: { number: 1 } })] }),
				}),
		}),
})

const made = () =>
	world((board) => {
		const bea = person(BEA, 2)
		board.issues.file({ id: "issue_a", title: "Ship it" }, bea, "k1")
		board.messages.post(
			{ id: "m1", homeType: "issue", home: "issue_a", body: "On it: the save drops an edit." },
			person(BEA, 3),
			"m1",
		)
	})

describe("a comment on an issue", () => {
	it("is a card with a row to reply inside it, which opens the reply box", async () => {
		const { layer } = made()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheIssue, {})
			const card = Locator.tag("div").pipe(Locator.and(Locator.attr("data-card", "comment")))
			// the words, and the row under them, are inside the one card
			yield* page
				.expect(Locator.inside(card, Locator.text("On it: the save drops an edit.")))
				.toExist()
			const row = HtmlLocator.role("button", { name: "Reply to Bea's comment" })
			yield* page.expect(Locator.inside(card, row)).toExist()
			yield* page.expect(HtmlLocator.label("Write a reply")).toBeAbsent()
			yield* page.click(row)
			yield* page.expect(HtmlLocator.label("Write a reply")).toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	// the box grows as words are written (the field sizes to its content: a layout the browser
	// does, seen at 1280 and 390); what a scene can pin is that it is one line at rest
	it("has one composer, one line: the face, the field, attach and send in one row", async () => {
		const { layer } = made()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheIssue, {})
			const row = Locator.tag("div").pipe(Locator.and(Locator.attr("data-row", "one-line")))
			yield* page.expect(row).toHaveCount(1)
			yield* page.expect(Locator.inside(row, Locator.tag("textarea"))).toHaveCount(1)
			yield* page
				.expect(Locator.inside(row, HtmlLocator.role("button", { name: "Send" })))
				.toHaveCount(1)
			yield* page
				.expect(Locator.inside(row, Locator.attr("aria-label", "Attach files")))
				.toHaveCount(1)
			yield* page.expect(Locator.inside(row, Locator.attr("aria-label", "Bea"))).toHaveCount(1)
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})
