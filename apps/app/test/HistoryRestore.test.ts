import { assert, describe, it } from "vitest"
import { DesignPage } from "../src/design/DesignPage.ts"
import { Naming } from "../src/design/FileTitle.ts"
import { NO_STEPS, stepsAtRest } from "../src/design/Steps.ts"
import { DocBody } from "../src/doc/Body.ts"
import { IssuesPage } from "../src/IssuesPage.ts"
import { closedDraft, draftAtRest, MAY_BE_FILED, writing } from "../src/NewIssue.ts"
import type { Draft } from "../src/NewIssue.ts"
import {
	closedProjectDraft,
	MAY_BE_CREATED,
	projectDraftAtRest,
	writingProject,
} from "../src/NewProject.ts"
import type { ProjectDraft } from "../src/NewProject.ts"
import { ProjectsPage } from "../src/ProjectsPage.ts"
import { MAY_BE_PASTED, pasteAtRest, TablePage } from "../src/TablePage.ts"
import { UndoKey } from "../src/UndoKey.ts"
import { Board } from "../src/whiteboard/Board.ts"
import { Side } from "../src/whiteboard/PageState.ts"
import { WhiteboardPage } from "../src/whiteboard/WhiteboardPage.ts"

// Back, forward and a reload bring a screen's Model back, and none of the calls that were out.
// So a Model saved while it said "a call is on its way" would wait for ever on an answer that
// is not coming. Each such screen says what history keeps of it (`restore`), and what it keeps
// is at rest.

describe("what history brings back", () => {
	it("has no undo or redo of a design on its way", () => {
		assert.deepStrictEqual(stepsAtRest({ busy: true, redo: [4], again: [7] }), {
			busy: false,
			redo: [4],
			again: [7],
		})
		assert.deepStrictEqual(stepsAtRest(NO_STEPS), NO_STEPS)
	})

	it("opens an issue that was being filed again, saying it may be filed", () => {
		const { picker: _, error: __, ...form } = writing("todo")
		const filing: Draft = { ...form, title: "Ship it", _tag: "Saving" }
		assert.deepStrictEqual(draftAtRest(filing), {
			...writing("todo"),
			title: "Ship it",
			error: MAY_BE_FILED,
		})
		// one still being written, or closed, is as it was
		assert.deepStrictEqual(draftAtRest(writing("todo")), writing("todo"))
		assert.deepStrictEqual(draftAtRest(closedDraft), closedDraft)
	})

	it("opens a project that was being created again, saying it may be created", () => {
		const { picker: _, error: __, ...form } = writingProject()
		const creating: ProjectDraft = { ...form, title: "Launch", _tag: "Saving" }
		assert.deepStrictEqual(projectDraftAtRest(creating), {
			...writingProject(),
			title: "Launch",
			error: MAY_BE_CREATED,
		})
		assert.deepStrictEqual(projectDraftAtRest(writingProject()), writingProject())
		assert.deepStrictEqual(projectDraftAtRest(closedProjectDraft), closedProjectDraft)
	})

	it("says a paste that was on its way may be in, under the grid", () => {
		assert.deepStrictEqual(pasteAtRest({ _tag: "Sending", text: "a\tb" }), {
			_tag: "Sent",
			note: MAY_BE_PASTED,
		})
		// one still open keeps its rows as written
		assert.deepStrictEqual(pasteAtRest({ _tag: "Open", text: "a\tb" }), {
			_tag: "Open",
			text: "a\tb",
		})
		assert.deepStrictEqual(pasteAtRest({ _tag: "Shut" }), { _tag: "Shut" })
		assert.deepStrictEqual(pasteAtRest({ _tag: "Sent", note: "2 rows added" }), {
			_tag: "Sent",
			note: "2 rows added",
		})
	})
})

/** The screens whose Model holds a call on its way: each must say what history brings back. */
const IN_FLIGHT = [
	["WhiteboardPage", WhiteboardPage],
	["WhiteboardBoard", Board],
	["DocBody", DocBody],
	["DesignPage", DesignPage],
	["UndoKey", UndoKey],
	["IssuesPage", IssuesPage],
	["ProjectsPage", ProjectsPage],
	["TablePage", TablePage],
] as const

/** The names among these that leave `restore` unsaid. */
const unsaid = (
	list: ReadonlyArray<readonly [string, { readonly definition: { readonly restore?: unknown } }]>,
) => list.flatMap(([name, component]) => (component.definition.restore === undefined ? [name] : []))

describe("a screen whose Model holds a call on its way", () => {
	it("says what Back brings back", () => {
		assert.deepStrictEqual(unsaid(IN_FLIGHT), [])
	})

	it("is caught when it leaves that unsaid", () => {
		assert.deepStrictEqual(unsaid([["Planted", { definition: { restore: undefined } }]]), [
			"Planted",
		])
	})

	// what is on its way is the layout's saver's: it comes back at rest (WhiteboardSaver.test.ts)
	it("comes back to a whiteboard with nobody yet heard here, and its name shown", () => {
		const restore = WhiteboardPage.definition.restore
		if (typeof restore !== "function") {
			throw new Error("the whiteboard's page says no function for what history keeps")
		}
		const back: unknown = restore(
			{
				error: null,
				side: Side.Canvas(),
				selected: [],
				shown: null,
				here: ["bea@example.com"],
				points: [{ from: "cy@example.com", tab: 1, at: { x: 1, y: 2 } }],
				prefix: "s1",
				// a field without the caret would come back: the name is shown instead
				naming: Naming.Typing({ was: "Launch sketch" }),
			},
			{ id: "w" },
		)
		assert.deepStrictEqual(back, {
			error: null,
			side: Side.Canvas(),
			selected: [],
			shown: null,
			here: [],
			points: [],
			prefix: "s1",
			naming: Naming.Shown(),
			// nobody is followed, and nothing of one's own is yet told the others
			following: null,
			mine: { view: null, at: null, laser: false },
		})
	})

	it("starts the workspace's undo key and a whiteboard's canvas afresh", () => {
		assert.strictEqual(UndoKey.definition.restore, false)
		assert.strictEqual(Board.definition.restore, false)
	})
})
