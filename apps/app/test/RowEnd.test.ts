import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { IssuesPage } from "../src/IssuesPage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN: an issue row's project sat far from its assignee and its date, with the row's often-empty
// cells (sub-issues, due date, delegate) between them. The project, the assignee and the day it was
// filed now end the row together.

/** The issue list as the shell draws it: under the words, the clock and the toasts. */
const AllIssues = Html.component({
	name: "AllIssues",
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
									props: { project: null, list: "all", layout: "list" },
								}),
						}),
				}),
		}),
})

/** What each of the row's cells says it is, in the row's order: "Project", "Assignee", … */
const cellNames = (root: Locator.Node) =>
	Locator.elements(root).flatMap((node) => {
		const text = Locator.textOf(node)
		return node.attrs?.["role"] === "gridcell" && text.includes(": ")
			? [text.slice(0, text.indexOf(": "))]
			: []
	})

describe("an issue row's end", () => {
	it("ends with the project, the assignee and the day it was filed, side by side", async () => {
		let names: ReadonlyArray<string> = []
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(AllIssues, {})
			yield* page.expect(Locator.text("Ship it")).toExist()
			yield* page
				.expect(
					Locator.make("the row's project cell", (root) => {
						names = cellNames(root)
						return Locator.elements(root).filter(
							(node) =>
								node.attrs?.["role"] === "gridcell" && Locator.textOf(node).startsWith("Project: "),
						)
					}),
				)
				.toHaveCount(1)
		}).pipe(
			Effect.scoped,
			Effect.provide(
				world((board) => {
					board.projects.create({ id: "p1", title: "Launch" }, person(BEA, 1), "k1")
					board.issues.file(
						{ id: "issue_a", title: "Ship it", project: "p1", assignee: BEA },
						person(BEA, 2),
						"k2",
					)
				}).layer,
			),
			Effect.runPromise,
		)
		// the cells often left empty first; the row ends with the project, the assignee, an SLA's time left and the dates, side by side
		assert.deepEqual(names, [
			"Priority",
			"Status",
			"Labels",
			"Estimate",
			"Sub-issues done",
			"Delegate",
			"Project",
			"Assignee",
			"SLA",
			"Due date",
			"Created",
		])
	})
})
