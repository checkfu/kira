import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { ToastProvider } from "effect/ui/kit"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { automateHref } from "../src/AutomateLink.ts"
import { comesTo } from "../src/AutomateView.ts"
import { IssueBoard } from "../src/IssueBoard.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A board's card carries what a list's row does: its key and who it is with, its status before its
// title, then its priority, labels and project as the row's chips. Display leaves out what it
// leaves out of a row, and an empty column is only its name.

const boardOf = (hidden: ReadonlyArray<string>) =>
	Html.component({ name: "TheBoard", model: Schema.Struct({}), message: StageMessage }).make({
		init: () => ({}),
		update: ($) => $.model,
		view: (h) =>
			LocaleProvider(h, {
				props: { locale: "en", labels: KIRA_WORDS },
				view: () =>
					ToastProvider(h, {
						props: {},
						view: () =>
							IssueBoard(h, {
								key: "board",
								props: { filter: {}, statuses: ["todo", "done"], hidden },
							}),
					}),
			}),
	})

const labelled = () =>
	world((board) => {
		board.projects.create({ id: "p1", title: "Launch" }, person(BEA, 1), "p")
		board.labels.create({ id: "l1", name: "Bug", color: "red" }, person(BEA, 1), "l")
		board.issues.file(
			{ id: "i1", title: "Fix the login", status: "todo", priority: "high", project: "p1" },
			person(BEA, 2),
			"i",
		)
		board.issues.edit("i1", "labels", "[]", '["l1"]', person(BEA, 3), "il")
	})

const card = Locator.make("the card", (root) =>
	Locator.elements(root).filter((node) => node.attrs?.["data-board-card"] !== undefined),
)
const inCard = (what: Locator.Locator) => Locator.inside(card, what)
const image = (name: string) => HtmlLocator.role("img", { name })

const drawn = (hidden: ReadonlyArray<string>) =>
	Effect.gen(function* () {
		const page = yield* HtmlPlay.make(boardOf(hidden), {})
		yield* TestHost.settle
		return page
	})

describe("a board's card", () => {
	it("says its key, who has it, its status and title, then its priority, labels and project", async () => {
		await Effect.gen(function* () {
			const page = yield* drawn([])
			yield* page.expect(inCard(Locator.text("KIR-1"))).toExist()
			yield* page.expect(inCard(image("No assignee"))).toExist()
			yield* page.expect(inCard(image("Todo"))).toExist()
			yield* page.expect(inCard(image("High"))).toExist()
			const [text] = page.root.all(card).map(Locator.textOf)
			assert.match(text ?? "", /KIR-1.*Fix the login.*Bug.*Launch/u)
			// a column with nothing in it is only its name
			yield* page.expect(Locator.text("Done")).toExist()
			yield* page.expect(Locator.text("Nothing here")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(labelled().layer), Effect.runPromise)
	})

	it("leaves out what Display leaves out", async () => {
		await Effect.gen(function* () {
			const page = yield* drawn(["labels", "project", "priority", "assignee"])
			yield* page.expect(inCard(Locator.text("Fix the login"))).toExist()
			for (const word of ["Bug", "Launch"]) {
				yield* page.expect(inCard(Locator.text(word))).toBeAbsent()
			}
			for (const name of ["High", "No assignee"]) {
				yield* page.expect(inCard(image(name))).toBeAbsent()
			}
		}).pipe(Effect.scoped, Effect.provide(labelled().layer), Effect.runPromise)
	})

	it("each column starts an automation for issues that come to it", async () => {
		await Effect.gen(function* () {
			const page = yield* drawn([])
			yield* page
				.expect(HtmlLocator.role("link", { name: "Automate issues that come to Done" }))
				.toHaveAttribute("href", automateHref(comesTo("done", undefined)))
		}).pipe(Effect.scoped, Effect.provide(labelled().layer), Effect.runPromise)
	})
})
