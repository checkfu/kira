import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { describe, it } from "vitest"
import { IssuesPage } from "../src/IssuesPage.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN in a walk of the issue list at 1440: a sub-issue stood among the rest, flat, with nothing to
// say whose it was. In All it sits under its parent, indented, and the parent folds its sub-issues
// away; the list shows them flat only when Display's Sub-issues is off.

const TheList = Html.component({
	name: "TheList",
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
						Toaster(h, {
							children: [
								h.div.children(
									h.nav.children(h.a.attrs({ href: "/inbox" }).children("Inbox")),
									IssuesPage(h, {
										key: "page",
										props: { project: null, list: "all", layout: "list" },
									}),
								),
							],
						}),
				}),
		}),
})

const seeded = () =>
	world((board) => {
		board.issues.file({ id: "issue_p", title: "Launch plan" }, person(BEA, 2), "k1")
		board.issues.file({ id: "issue_other", title: "Unrelated chore" }, person(BEA, 3), "k2")
		board.issues.file(
			{ id: "issue_c", title: "Write the notes", parent: "issue_p" },
			person(BEA, 4),
			"k3",
		)
	})

describe("sub-issues in the issue list", () => {
	it("sit under their parent, which folds them away", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheList, {})
			yield* page.expect(Locator.text("Launch plan")).toExist()
			// the parent has the fold: one sub-issue under it
			yield* page.click(HtmlLocator.role("button", { name: "Hide sub-issues (1)" }))
			yield* TestHost.settle
			yield* page.expect(Locator.text("Write the notes")).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Show sub-issues (1)" }))
			yield* TestHost.settle
			yield* page.expect(Locator.text("Write the notes")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("one whose parent is in another group says whose it is, so it does not read as top-level", async () => {
		const { layer } = world((board) => {
			board.issues.file(
				{ id: "issue_p", title: "Launch plan", status: "in_progress" },
				person(BEA, 2),
				"k1",
			)
			board.issues.file(
				{ id: "issue_c", title: "Write the notes", parent: "issue_p" },
				person(BEA, 3),
				"k2",
			)
			board.issues.file({ id: "issue_o", title: "Unrelated chore" }, person(BEA, 4), "k3")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheList, {})
			yield* page.expect(Locator.text("Write the notes")).toExist()
			yield* page.expect(Locator.text("↳ parent KIR-1")).toExist()
			// the issue with no parent says nothing of one, and the parent itself neither
			yield* page.expect(Locator.text("↳ parent KIR-2")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("one nested under its parent in the list needs no such words", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheList, {})
			yield* page.expect(Locator.text("Write the notes")).toExist()
			yield* page.expect(Locator.text("↳ parent KIR-1")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
