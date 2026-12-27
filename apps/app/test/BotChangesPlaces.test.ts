import { makeBoard } from "@kira/board/Board"
import type { Board } from "@kira/board/Board"
import type { SessionLine, UndoGroup } from "@kira/board/Sessions"
import { person } from "@kira/board/Values"
import { Effect } from "effect"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { Changes } from "../src/bots/Changes.ts"
import { DialogFrame } from "../src/ui/uicontext/components/Dialog.ts"
import {
	AppRoute,
	automationHref,
	channelHref,
	cycleHref,
	docHref,
	projectHref,
	rowHref,
	tableHref,
	whiteboardHref,
} from "../src/routes.ts"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { BEA } from "./world.ts"

// A list of changes, a group a record: each group's heading leads to that record's own page, and
// a record that is gone has none, as nothing of it can be put back.

/** Everything Bea changed since the start, as the page asks for it. */
const GROUP: UndoGroup = { by: BEA, from: 0, until: Number.MAX_SAFE_INTEGER }

/** The page on what the board answers of Bea's changes. */
const page = (board: Board, lines: ReadonlyArray<SessionLine>) =>
	Effect.map(HtmlScene.make(Changes, { shows: { _tag: "Changes", by: BEA, from: 0 } }), (s) =>
		s
			.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
			.loaded("people", board.people.list())
			.loaded("bots", [])
			.loaded("projects", [])
			.loaded("group", lines)
			.expectMount(DialogFrame({})),
	)

const scene = (
	seed: (board: Board) => void,
	work: (s: Effect.Success<ReturnType<typeof page>>) => void,
) => {
	const board = makeBoard(memory())
	board.people.join(BEA, "Bea", person(BEA, 1))
	seed(board)
	const lines = board.undoGroups.changes(GROUP, person(BEA, 100))
	Effect.runSync(Effect.scoped(Effect.map(page(board, lines), work)))
}

const heading = (name: string) => HtmlLocator.role("link", { name })

describe("a list of changes, by record", () => {
	it("heads each group with a link to its own record's page", () => {
		scene(
			(board) => {
				board.projects.create({ id: "p1", title: "Launch" }, person(BEA, 2), "p1")
				board.docs.create({ id: "d1", title: "Plan", text: "Words.\n" }, person(BEA, 3), "d1")
				board.docs.create({ id: "w1", kind: "whiteboard", title: "Sketch" }, person(BEA, 4), "w1")
				board.channels.create({ id: "c1", title: "general" }, person(BEA, 5), "c1")
				board.tables.create({ id: "t1", title: "Hires" }, person(BEA, 6), "t1")
				board.tables.addRow({ id: "r1", table: "t1", cells: {} }, person(BEA, 7), "r1")
				board.automations.create({ id: "a1", title: "Weekly notes" }, person(BEA, 8), "a1")
				board.automations.edit("a1", "description", "", "Every Monday", person(BEA, 9), "a1d")
				board.cycles.create(
					{ id: "y1", name: "Cycle 1", start: 19_700_101, end: 19_700_102 },
					person(BEA, 10),
					"y1",
				)
				board.cycles.close("y1", { _tag: "Stay" }, person(BEA, 4 * 86_400_000), "y1c")
				board.cycles.edit("y1", "archived", false, true, person(BEA, 5 * 86_400_000), "y1a")
			},
			(s) => {
				s.expect(heading("Launch"))
					.toHaveAttribute("href", projectHref("p1"))
					.expect(heading("Plan"))
					.toHaveAttribute("href", docHref("d1"))
					// a whiteboard has its own page
					.expect(heading("Sketch"))
					.toHaveAttribute("href", whiteboardHref("w1"))
					.expect(heading("# general"))
					.toHaveAttribute("href", channelHref("c1"))
					// a table's rows are under it, each line leading to its row
					.expect(HtmlLocator.role("link", { name: "Hires" }))
					.toHaveCount(1)
					.expect(Locator.attr("href", rowHref("r1")))
					.toExist()
					.expect(Locator.attr("href", tableHref("t1")))
					.toExist()
					.expect(heading("Weekly notes"))
					.toHaveAttribute("href", automationHref("a1"))
					.expect(heading("Cycle 1"))
					.toHaveAttribute("href", cycleHref("y1"))
					.expect(Locator.text("closed a cycle", { exact: false }))
					.toExist()
					.expect(Locator.text("deleted a cycle", { exact: false }))
					.toExist()
					// none of them is gone
					.expect(Locator.text("Erased since"))
					.toBeAbsent()
					// each line names its record with the article its word takes
					.expect(Locator.text("made an automation", { exact: false }))
					.toExist()
					.expect(Locator.text("edited an automation", { exact: false }))
					.toExist()
					.expect(Locator.text("made a table", { exact: false }))
					.toExist()
					.expect(Locator.text("a automation", { exact: false }))
					.toBeAbsent()
			},
		)
	})

	it("shows a long group's first lines, and the rest when asked", () => {
		scene(
			(board) => {
				board.tables.create({ id: "t1", title: "Hires" }, person(BEA, 2), "t1")
				for (let n = 1; n <= 30; n += 1) {
					board.tables.addRow({ id: `r${n}`, table: "t1", cells: {} }, person(BEA, 2 + n), `r${n}`)
				}
				board.docs.create({ id: "d1", title: "Plan", text: "Words.\n" }, person(BEA, 50), "d1")
			},
			(s) => {
				const undo = HtmlLocator.role("button", { name: /^Undo: made a row$/u })
				s.expect(HtmlLocator.role("link", { name: "Hires" }))
					.toHaveCount(1)
					.expect(undo)
					.toHaveCount(19)
					// all of them are counted, and undone, whether shown or not
					.expect(HtmlLocator.role("button", { name: "Undo all 32" }))
					.toExist()
					.click(HtmlLocator.role("button", { name: "Show 11 more" }))
					.expect(undo)
					.toHaveCount(30)
					.expect(HtmlLocator.role("button", { name: /^Show \d+ more$/u }))
					.toBeAbsent()
			},
		)
	})

	it("puts a file under what it is on", () => {
		scene(
			(board) => {
				board.docs.create({ id: "d1", title: "Plan", text: "Words.\n" }, person(BEA, 2), "d1")
				const file = { id: "f1", name: "a.png", kind: "image/png", size: 1, digest: "0".repeat(64) }
				board.files.begin(file, "files/f1", person(BEA, 3))
				board.files.attach("f1", "doc", "d1", person(BEA, 4), "f1")
			},
			(s) => {
				s.expect(heading("Plan"))
					.toHaveCount(1)
					.expect(Locator.text("made a file", { exact: false }))
					.toExist()
			},
		)
	})

	it("names what has no page of its own, and leads to what has one", () => {
		scene(
			(board) => {
				board.labels.create({ id: "l1", name: "Bug" }, person(BEA, 2), "l1")
				board.labels.edit("l1", "archived", false, true, person(BEA, 3), "l1a")
				board.dashboards.create({ id: "s1", title: "Health" }, person(BEA, 4), "s1")
			},
			(s) => {
				s.expect(Locator.text("Bug", { exact: true }))
					.toExist()
					.expect(Locator.text("archived the label", { exact: false }))
					.toExist()
					.expect(heading("Health"))
					.toHaveAttribute("href", AppRoute.Dashboard.href({ params: { id: "s1" } }))
			},
		)
	})

	it("lists nothing of a record that is gone, and never links one that has no page", () => {
		scene(
			(board) => {
				board.issues.file({ id: "i1", title: "Login fails" }, person(BEA, 2), "i1")
				board.issues.edit("i1", "archived", false, true, person(BEA, 3), "i1a")
				board.issues.purge("i1", person(BEA, 4), "i1p")
				board.labels.create({ id: "l1", name: "Bug" }, person(BEA, 5), "l1")
			},
			(s) => {
				// no undo brings an erased record back, so none of its changes still stands
				s.expect(Locator.text("Erased since"))
					.toBeAbsent()
					.expect(Locator.text("an issue", { exact: false }))
					.toBeAbsent()
					// a label is still here, with no page of its own: named, not erased, not a wrong link
					.expect(Locator.text("Bug", { exact: true }))
					.toExist()
					.expect(HtmlLocator.role("link", { name: /Bug|Login fails/u }))
					.toBeAbsent()
			},
		)
	})
})
