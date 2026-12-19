import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlPlay } from "effect/ui/html/testing"
import { ToastProvider } from "effect/ui/kit"
import { Locator } from "effect/ui/testing"
import { describe, expect, it } from "vitest"
import { IssuesPage } from "../src/IssuesPage.ts"
import { LiveIssues } from "../src/LiveIssues.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { ownSlotWidth } from "../src/ui/uicontext/components/RecordList.core.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN 2026-12-18 (KIR-971): label chips began at a different place on every row and project chips
// were set by their own width, so both zigzagged down the list. A column of chips has the room of
// its widest value, the same on every row, whatever a row's title or how many chips it holds.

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
								h.div.children(
									LiveIssues(h, { key: "live" }),
									IssuesPage(h, {
										key: "page",
										props: { project: null, list: "all", layout: "list" },
									}),
								),
						}),
				}),
		}),
})

const made = () =>
	world((board) => {
		const bea = person(BEA, 2)
		board.projects.create({ id: "pa", title: "kira" }, bea, "pa")
		board.projects.create({ id: "pb", title: "Checkfu v0.0.8 and more" }, bea, "pb")
		board.labels.create({ id: "l1", name: "A", color: "blue" }, bea, "l1")
		board.labels.create({ id: "l2", name: "Bots and the like", color: "green" }, bea, "l2")
		board.issues.file(
			{ id: "i1", title: "Short", project: "pa", labels: ["l1"] },
			person(BEA, 3),
			"i1",
		)
		board.issues.file(
			{
				id: "i2",
				title: "A title that runs on and on far past where any row could hold it at all",
				project: "pb",
				labels: ["l1", "l2"],
			},
			person(BEA, 4),
			"i2",
		)
		board.labels.create({ id: "l3", name: "Third", color: "red" }, bea, "l3")
		board.issues.file(
			{ id: "i4", title: "Three labels", labels: ["l1", "l2", "l3"] },
			person(BEA, 6),
			"i4",
		)
		board.issues.file({ id: "i3", title: "Nothing here" }, person(BEA, 5), "i3")
	})

describe("the issues list's chip columns", () => {
	it("are one width on every row, whatever the title or the chips", async () => {
		const { layer } = made()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(AllIssues, {})
			yield* page.expect(Locator.text("Nothing here")).toExist()
			const widths = (column: string) =>
				page.root.all(Locator.attr("data-column", column)).map((node) => node.attrs?.["style"])
			const labels = widths("labels")
			const projects = widths("project")
			// a slot for every row, empty or not, so what follows stays where it is
			expect(labels).toHaveLength(4)
			expect(projects).toHaveLength(4)
			expect(new Set(labels).size).toBe(1)
			expect(new Set(projects).size).toBe(1)
			expect(labels[0]).toBeDefined()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("take the room of their widest value: a project's name, one room for labels", () => {
		expect(ownSlotWidth(true, 3)).toBe(ownSlotWidth(true, 40))
		expect(ownSlotWidth(false, 22)).toContain("22 * .85ch")
	})

	// KIR-972: a row is calm. Labels a dot and a muted name, two then "+N", no outline; the project
	// plain words; no mark at all for an assignee that is not there
	it("draw labels as a dot and a name, two at most, a project as plain words, and nothing empty", async () => {
		const { layer } = made()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(AllIssues, {})
			yield* page.expect(Locator.text("Nothing here")).toExist()
			// the issue with three labels names two and counts the third
			const three = Locator.attr("data-chip", "Third")
			yield* page.expect(three).toBeAbsent()
			yield* page.expect(Locator.text("+1")).toHaveCount(1)
			yield* page.expect(Locator.attr("data-chip", "Bots and the like")).toHaveCount(2)
			// no outlined pill in the list: neither a label's nor a project's
			yield* page.expect(Locator.attr("data-tone", "blue")).toBeAbsent()
			yield* page.expect(Locator.text("kira")).toExist()
			// no assignee: no ring, no "No assignee"
			yield* page.expect(Locator.attr("title", "No assignee")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})
