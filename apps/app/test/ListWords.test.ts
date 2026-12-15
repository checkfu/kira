import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { IssuesPage, TRIAGE_SAYS } from "../src/IssuesPage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// The issue lists read by someone who meets them first: each says what it is and what its
// marks count, in plain words.

/** An issue list as the shell draws it: under the words, the clock and the toasts. */
const TheList = Html.component({
	name: "TheList",
	props: Schema.Struct({ list: Schema.Literals(["all", "triage"]) }),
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
								IssuesPage(h, {
									key: "page",
									props: { project: null, list: h.props.list, layout: "list" },
								}),
						}),
				}),
		}),
})

describe("an issue list's words", () => {
	it("says at Triage's top what waits there, and nowhere else", async () => {
		const { layer } = world()
		await Effect.gen(function* () {
			const triage = yield* HtmlPlay.make(TheList, { list: "triage" })
			yield* triage.expect(Locator.text(TRIAGE_SAYS)).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		await Effect.gen(function* () {
			const all = yield* HtmlPlay.make(TheList, { list: "all" })
			yield* all.expect(Locator.text(TRIAGE_SAYS)).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(world().layer), Effect.runPromise)
	})

	// SEEN in a bug bash: Triage says new issues wait there, yet its New issue filed in Backlog and
	// the issue went somewhere else. Filed from Triage, an issue waits in Triage
	it("files a new issue from Triage into Triage, where it is listed", async () => {
		const { layer } = world()
		await Effect.gen(function* () {
			const triage = yield* HtmlPlay.make(TheList, { list: "triage" })
			yield* triage.expect(Locator.text("Nothing to triage")).toExist()
			yield* triage.press("c")
			yield* triage.type(HtmlLocator.label("Issue title"), "prj-tri waits")
			yield* triage.click(HtmlLocator.role("button", { name: "Create issue" }))
			yield* triage.expect(Locator.text("prj-tri waits")).toExist()
			yield* triage.expect(Locator.text("Nothing to triage")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN on a phone: a row's sub-issues read as a bare "0%", a percent of nothing named. The row
	// counts them in the words the issue's own page uses: "0 of 1 done".
	it("counts a row's sub-issues in words, as the issue's page does", async () => {
		const { layer } = world((board) => {
			board.issues.file({ id: "issue_a", title: "Launch" }, person(BEA, 2), "k1")
			board.issues.file(
				{ id: "issue_b", title: "Write the notes", parent: "issue_a", status: "todo" },
				person(BEA, 2),
				"k2",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheList, { list: "all" })
			yield* page.expect(Locator.text("Launch")).toExist()
			yield* page.expect(Locator.text("0 of 1 done")).toExist()
			yield* page.expect(Locator.text("0%")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN on a phone: a row's second line (its sub-issue count, its dates) began at the row's left
	// edge, under the row's marks, not under its title. The title and that line now share one box
	// beside the marks, so on a phone the second line starts where the title does.
	it("keeps a row's second line in one box with its title, beside the marks", async () => {
		const { layer } = world((board) => {
			board.issues.file({ id: "issue_a", title: "Launch" }, person(BEA, 2), "k1")
			board.issues.file(
				{ id: "issue_b", title: "Write the notes", parent: "issue_a", status: "todo" },
				person(BEA, 2),
				"k2",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheList, { list: "all" })
			const row = HtmlLocator.role("row", { name: /Launch/u })
			yield* page.expect(row).toExist()
			const body = Locator.inside(row, Locator.attr("data-row-body"))
			yield* page.expect(body).toHaveCount(1)
			yield* page
				.expect(Locator.inside(body, HtmlLocator.role("gridcell", { name: /^Launch/u })))
				.toExist()
			yield* page.expect(Locator.inside(body, Locator.text("0 of 1 done"))).toExist()
			// the marks stay outside it: the key leads the row
			yield* page.expect(Locator.inside(body, Locator.text("KIR-1"))).toBeAbsent()
			yield* page.expect(Locator.inside(row, Locator.text("KIR-1"))).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("names the filter's fields for what they mean", async () => {
		const { layer } = world()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheList, { list: "all" })
			yield* page.click(HtmlLocator.role("button", { name: "Filter" }))
			yield* page
				.expect(HtmlLocator.role("menuitemcheckbox", { name: "Handed to a bot" }))
				.toExist()
			yield* page
				.expect(HtmlLocator.role("menuitemcheckbox", { name: "Written by a connected app" }))
				.toExist()
			yield* page.expect(HtmlLocator.role("menuitemcheckbox", { name: "Sub-issue of" })).toExist()
			yield* page.expect(HtmlLocator.role("menuitemcheckbox", { name: "Delegate" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
