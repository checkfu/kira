import { Schema } from "effect"

// A design's ⌘Z and ⌘⇧Z. ⌘Z puts back the person's own latest change to this design,
// never one made elsewhere, and the board answers with the line of history that undo wrote: undoing that line is
// the redo. So the page keeps, for this visit, the undo lines it was answered with (`redo`) and
// the redo lines (`again`): ⌘Z takes back a redo by its line first, since the board's "latest
// change" walks past a line that undoes another. A change of the page's own clears both, as a
// new step has no redo after it.

/** How many lines each list keeps: the oldest go first. */
export const STEPS_KEPT = 50

export const Steps = Schema.Struct({
	/** an undo or a redo is on its way: the next press waits for it, or both would take one line */
	busy: Schema.Boolean,
	/** the undo lines this page was answered with, newest last: ⌘⇧Z undoes the newest */
	redo: Schema.Array(Schema.Int),
	/** the redo lines, newest last: ⌘Z undoes the newest before anything else */
	again: Schema.Array(Schema.Int),
})
export type Steps = typeof Steps.Type

export const NO_STEPS: Steps = { busy: false, redo: [], again: [] }

/** The steps after Back, forward or a reload: an undo or redo that was on its way is not. */
export const stepsAtRest = (steps: Steps): Steps => ({ ...steps, busy: false })

/** What ⌘Z or ⌘⇧Z asks for: a line undone by its number, the latest change, or nothing. */
export type Step =
	| { readonly _tag: "Line"; readonly seq: number }
	| { readonly _tag: "Latest" }
	| { readonly _tag: "None" }

export const undoStep = (steps: Steps): Step => {
	const seq = steps.again.at(-1)
	return seq === undefined ? { _tag: "Latest" } : { _tag: "Line", seq }
}

export const redoStep = (steps: Steps): Step => {
	const seq = steps.redo.at(-1)
	return seq === undefined ? { _tag: "None" } : { _tag: "Line", seq }
}

const without = (lines: ReadonlyArray<number>, seq: number | null) =>
	seq === null ? lines : lines.filter((line) => line !== seq)

// a line the page was answered with once is kept once, so a retried answer adds nothing
const pushed = (lines: ReadonlyArray<number>, line: number | undefined) =>
	line === undefined || lines.includes(line) ? lines : [...lines, line].slice(-STEPS_KEPT)

/**
 * The lists once an undo or a redo is answered: the line it went by (`from`) leaves its list,
 * done or refused, and the line it wrote, if the board named one, joins the other. A board from
 * before names none: then there is nothing more to redo.
 */
export const afterStep = (
	steps: Steps,
	answer: {
		readonly by: "undo" | "redo"
		readonly from: number | null
		readonly done: boolean
		readonly line?: number | undefined
	},
): Steps => {
	const line = answer.done ? answer.line : undefined
	return answer.by === "undo"
		? { busy: false, again: without(steps.again, answer.from), redo: pushed(steps.redo, line) }
		: { busy: false, redo: without(steps.redo, answer.from), again: pushed(steps.again, line) }
}

/** A change of the page's own: nothing is left to redo. */
export const cleared = (steps: Steps): Steps => ({ ...steps, redo: [], again: [] })
