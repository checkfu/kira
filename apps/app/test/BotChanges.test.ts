import { refusal } from "@kira/board/Refused"
import { makeBoard } from "@kira/board/Board"
import type { UndoGroup } from "@kira/board/Sessions"
import { person } from "@kira/board/Values"
import { Effect } from "effect"
import { Command } from "effect/ui"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { Changes } from "../src/bots/Changes.ts"
import { PlanGroupUndo, UndoGroupRun } from "../src/Kira.ts"
import { DialogFrame } from "../src/ui/uicontext/components/Dialog.ts"
import { showToast, ToastProvider } from "../src/ui/uicontext/components/Toast.ts"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { BEA } from "./world.ts"

// Undo all on a list of changes: not asked, its preview open while the plan is worked out, the
// preview with its plan, or run. Driven as a person drives it, on what a real board answers.

/** Everything Bea changed since the start, as the page asks for it. */
const GROUP: UndoGroup = { by: BEA, from: 0, until: Number.MAX_SAFE_INTEGER }

/** What an ask comes back with is left aside: a scene matches it by its arguments. */
const asked = Command.match({ onSuccess: () => "done", onFailure: () => "failed" })

/** A board where Bea filed two issues, with what the page reads of it and what Undo all answers. */
const told = () => {
	const board = makeBoard(memory())
	board.people.join(BEA, "Bea", person(BEA, 1))
	board.issues.file({ id: "i1", title: "Login fails" }, person(BEA, 2), "k1")
	board.issues.file({ id: "i2", title: "Logout fails" }, person(BEA, 3), "k2")
	const lines = board.undoGroups.changes(GROUP, person(BEA, 4))
	const plan = board.undoGroups.plan(GROUP, person(BEA, 4))
	const run = board.undoGroups.run(plan, person(BEA, 5), "undo-1")
	return { lines, plan, run, people: board.people.list() }
}

const page = () => {
	const { lines, plan, run, people } = told()
	return Effect.map(
		HtmlScene.make(Changes, { shows: { _tag: "Changes", by: BEA, from: 0 } }),
		(s) => ({
			lines,
			plan,
			run,
			s: s
				.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
				.loaded("people", people)
				.loaded("bots", [])
				.loaded("projects", [])
				.loaded("group", lines)
				.expectMount(DialogFrame({})),
		}),
	)
}
const scene = (work: (at: Effect.Success<ReturnType<typeof page>>) => void) =>
	Effect.runSync(Effect.scoped(Effect.map(page(), work)))

/** What the page says in a toast once the group undo ran. */
const ranToast = showToast({
	id: "bots:group:undo-1",
	title: "Put back 2 changes.",
	variant: "success",
})
const UNDID = "Undid that undo: 2 changes as they were again."

const button = (name: string | RegExp) => HtmlLocator.role("button", { name })
const preview = HtmlLocator.role("dialog", { name: /^Undo all from / })
const within = (name: string | RegExp) => Locator.inside(preview, button(name))
const undoAll = button(/^Undo (it|all \d+)$/u)

describe("Undo all on a list of changes", () => {
	it("explains a conflict without hovering over the line", () => {
		scene(({ s, plan }) => {
			const why = "This channel still has messages, so it stays open."
			const lines = plan.run.lines.map((line, at) =>
				at === 0 ? { ...line, outcome: "conflict" as const, why } : line,
			)
			s.click(undoAll)
				.expectExact(PlanGroupUndo.make({ group: GROUP }).pipe(asked))
				.resolve(PlanGroupUndo, { ...plan, run: { lines, undone: 1, left: 1 } })
				.expect(preview)
				.toHaveText(/still has messages/u)
				.expect(Locator.inside(Locator.tag("li"), Locator.text(why, { exact: false })))
				.toExist()
		})
	})

	it("opens a preview that works out its plan, says it, and closes on cancel with nothing asked", () => {
		scene(({ s, plan }) => {
			s.expect(preview)
				.toBeAbsent()
				.click(undoAll)
				.expectExact(PlanGroupUndo.make({ group: GROUP }).pipe(asked))
				// its plan is not here yet: it says so, and there is nothing to confirm
				.expect(preview)
				.toHaveText(/Working out what can be put back…/u)
				.expect(within("Undo all"))
				.toHaveAttribute("disabled", "")
				.expect(Locator.text("Will be put back"))
				.toBeAbsent()
				.resolve(PlanGroupUndo, plan)
				// planned: what goes back, on the button and marked on each line
				.expect(preview)
				.toHaveText(/2 changes will be put back, newest first\./u)
				.expect(within("Put back 2"))
				.toExist()
				.expect(Locator.text("Will be put back"))
				.toHaveCount(2)
				.click(within("Cancel"))
				.expectNone()
				.expect(preview)
				.toBeAbsent()
				.expect(Locator.text("Will be put back"))
				.toBeAbsent()
		})
	})

	it("drops a plan that comes back after its preview closed", () => {
		scene(({ s, plan }) => {
			s.click(undoAll)
				.keepPending(PlanGroupUndo)
				.click(within("Cancel"))
				.resolve(PlanGroupUndo, plan)
				.expect(preview)
				.toBeAbsent()
				.expect(Locator.text("Will be put back"))
				.toBeAbsent()
		})
	})

	it("requires another review after a stale confirmation", () => {
		scene(({ s, plan }) => {
			const title = "The preview is out of date. Review the changes again before undoing."
			s.click(undoAll)
				.resolve(PlanGroupUndo, plan)
				.click(within("Put back 2"))
				.expectExact(UndoGroupRun.make({ action: { reviewed: plan.reviewed } }).pipe(asked))
				.fail(UndoGroupRun, refusal("Changed"))
				.sent(ToastProvider, showToast({ id: `bots:${title}`, title, variant: "danger" }))
				.expect(preview)
				.toBeAbsent()
				.expect(Locator.text("Will be put back"))
				.toBeAbsent()
				.click(undoAll)
				.expectExact(PlanGroupUndo.make({ group: GROUP }).pipe(asked))
				.resolve(PlanGroupUndo, plan)
				.expect(within("Put back 2"))
				.toExist()
		})
	})
	it("ignores the first reply after cancelling and opening another preview", () => {
		scene(({ s, plan }) => {
			s.click(undoAll)
				.keepPending(PlanGroupUndo)
				.click(within("Cancel"))
				.click(undoAll)
				.keepPending(PlanGroupUndo)
				.resolve(PlanGroupUndo, plan)
				.expect(preview)
				.toHaveText(/Working out/u)
				.resolve(PlanGroupUndo, plan)
				.expect(within("Put back 2"))
				.toExist()
		})
	})
	it("drops a late preview when the changes page switches groups", () => {
		scene(({ s, plan }) => {
			s.click(undoAll)
				.keepPending(PlanGroupUndo)
				.props(() => ({ shows: { _tag: "Changes", by: BEA, from: 10 } }))
				.loaded("group", [])
				.resolve(PlanGroupUndo, plan)
				.expect(preview)
				.toBeAbsent()
		})
	})
	it("runs once confirmed, marks how each line ended, and can undo that undo once", () => {
		scene(({ s, plan, run }) => {
			s.click(undoAll)
				.resolve(PlanGroupUndo, plan)
				.click(within("Put back 2"))
				.expectExact(UndoGroupRun.make({ action: { reviewed: plan.reviewed } }).pipe(asked))
				// the preview is closed while it runs, and nothing is marked yet
				.expect(preview)
				.toBeAbsent()
				.expect(Locator.text("Will be put back"))
				.toBeAbsent()
				.expect(button("Undo that undo"))
				.toBeAbsent()
				.resolve(UndoGroupRun, { run, key: "undo-1" })
				.sent(ToastProvider, ranToast)
				.expect(Locator.text("Put back"))
				.toHaveCount(2)
				.click(button("Undo that undo"))
				.expectExact(UndoGroupRun.make({ action: { undo: "undo-1" } }).pipe(asked))
				.resolve(UndoGroupRun, { run, key: "undo-2" })
				.sent(ToastProvider, showToast({ id: `bots:${UNDID}`, title: UNDID, variant: "success" }))
				// that undo is spent: no marks, and no second go at it from here
				.expect(Locator.text("Put back"))
				.toBeAbsent()
				.expect(button("Undo that undo"))
				.toBeAbsent()
		})
	})

	// SEEN: with 754 changes to put back the page looked untouched for seconds, and Undo all could be
	// pressed again, which lost Undo that undo
	it("says it is putting them back while it runs, and can't be asked again meanwhile", () => {
		scene(({ s, plan, run }) => {
			s.click(undoAll)
				.resolve(PlanGroupUndo, plan)
				.click(within("Put back 2"))
				.keepPending(UndoGroupRun)
				.expect(undoAll)
				.toBeAbsent()
				.expect(button("Putting back…"))
				.toBeDisabled()
				.resolve(UndoGroupRun, { run, key: "undo-1" })
				.sent(ToastProvider, ranToast)
				.expect(button("Putting back…"))
				.toBeAbsent()
				.expect(button("Undo that undo"))
				.toExist()
		})
	})

	it("leaves a preview opened on another list as it is when a run's answer comes back under it", () => {
		scene(({ s, lines, plan, run }) => {
			s.click(undoAll)
				.resolve(PlanGroupUndo, plan)
				.click(within("Put back 2"))
				.keepPending(UndoGroupRun)
				.props(() => ({ shows: { _tag: "Changes", by: BEA, from: 10 } }))
				.loaded("group", lines)
				.click(undoAll)
				.keepPending(PlanGroupUndo)
				.resolve(UndoGroupRun, { run, key: "undo-1" })
				// said in the toast; the list is marked by the preview that is open, not by the run
				.sent(ToastProvider, ranToast)
				.expect(preview)
				.toHaveText(/Working out what can be put back…/u)
				.expect(Locator.text("Put back"))
				.toBeAbsent()
				.resolve(PlanGroupUndo, plan)
				.expect(within("Put back 2"))
				.toExist()
		})
	})

	it("keeps a run's marks until Undo all is asked again", () => {
		scene(({ s, plan, run }) => {
			s.click(undoAll)
				.resolve(PlanGroupUndo, plan)
				.click(within("Put back 2"))
				.resolve(UndoGroupRun, { run, key: "undo-1" })
				.sent(ToastProvider, ranToast)
				.expect(Locator.text("Put back"))
				.toHaveCount(2)
				.click(undoAll)
				.keepPending(PlanGroupUndo)
				.expect(Locator.text("Put back"))
				.toBeAbsent()
				.expect(button("Undo that undo"))
				.toBeAbsent()
				.expect(preview)
				.toHaveText(/Working out what can be put back…/u)
				.resolve(PlanGroupUndo, plan)
				.expect(Locator.text("Will be put back"))
				.toHaveCount(2)
		})
	})
})

describe("what a run of an automation changed", () => {
	// KIR-229: an import's page is Settings' Import's, and its confirm asks about the import
	it("puts an import's page under Settings and asks to undo the import", () => {
		const { lines, plan: base, people } = told()
		const plan = { ...base, reviewed: { group: { import: "imp1" }, revision: "import-review" } }
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(Changes, { shows: { _tag: "Import", id: "imp1" } }), (s) =>
					s
						.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
						.loaded("people", people)
						.loaded("bots", [])
						.loaded("projects", [])
						.loaded("group", lines)
						.expectMount(DialogFrame({}))
						.expect(HtmlLocator.role("link", { name: "Import" }))
						.toHaveAttribute("href", "/settings/import")
						.expect(HtmlLocator.role("link", { name: "Bots" }))
						.toBeAbsent()
						.click(undoAll)
						.expectExact(PlanGroupUndo.make({ group: { import: "imp1" } }).pipe(asked))
						.resolve(PlanGroupUndo, plan)
						.expect(HtmlLocator.role("dialog", { name: "Undo this import?" }))
						.toExist()
						.click(button("Put back 2"))
						.expectExact(UndoGroupRun.make({ action: { reviewed: plan.reviewed } }).pipe(asked))
						.resolve(UndoGroupRun, { run: plan.run, key: "undo-1" })
						.sent(ToastProvider, ranToast),
				),
			),
		)
	})

	it("names the run and undoes all of it as that run's", () => {
		const board = makeBoard(memory())
		const bot = `agent_${"c".repeat(32)}`
		board.people.join(BEA, "Bea", person(BEA, 1))
		board.bots.connect(bot, "Rex", person(BEA, 2))
		board.automations.create({ id: "a1", title: "Triage" }, person(BEA, 3), "a1")
		const saved = board.automations.saveDraft(
			"a1",
			0,
			{
				trigger: { kind: "manual" },
				start: "look",
				steps: { look: { kind: "agent", prompt: "Look.", next: null } },
				bot,
				budget: 100,
			},
			person(BEA, 4),
			"d1",
		)
		board.automations.turnOn("a1", 1, saved.digest, {}, person(BEA, 5), "on")
		const admitted = board.automations.runNow("a1", person(BEA, 6), "r1")
		const run = admitted.outcome === "admitted" ? admitted.run : ""
		board.issues.file(
			{ id: "i1", title: "Login fails" },
			{ ...board.bots.admit(BEA, bot, "mcp", 7), run },
			"k1",
		)
		const lines = board.undoGroups.changes({ run }, person(BEA, 8))
		const plan = board.undoGroups.plan({ run }, person(BEA, 9))
		Effect.runSync(
			Effect.scoped(
				Effect.map(
					HtmlScene.make(Changes, {
						shows: { _tag: "Run", automation: "a1", number: "1" },
					}),
					(s) =>
						s
							.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
							.loaded("people", board.people.list())
							.loaded("bots", [])
							.loaded("projects", [])
							.loaded("group", lines)
							// its automation's name is covered in AutomationRunChanges.test.ts
							.keepPending("automation")
							.expectMount(DialogFrame({}))
							.expect(HtmlLocator.role("link", { name: "Run 1" }))
							.toHaveAttribute("href", "/automation/a1/run/1")
							.click(undoAll)
							.expectExact(PlanGroupUndo.make({ group: { run } }).pipe(asked))
							.resolve(PlanGroupUndo, plan)
							.expect(preview)
							.toHaveText(/will be put back, newest first\./u)
							.click(within("Put back 1"))
							.expectExact(UndoGroupRun.make({ action: { reviewed: plan.reviewed } }).pipe(asked))
							.resolve(UndoGroupRun, { run: plan.run, key: "run-undo" })
							.sent(
								ToastProvider,
								showToast({
									id: "bots:group:run-undo",
									title: "Put back 1 change.",
									variant: "success",
								}),
							),
				),
			),
		)
	})
})
