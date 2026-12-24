import { Schema } from "effect"

// The ⌘Z and ⌘⇧Z of a design, and of the rest of the workspace (UndoKey.ts). ⌘Z puts back the
// person's own latest change there, never one made elsewhere, and the board answers with the line of
// history that undo wrote: undoing that line is the redo. So the page keeps, for this visit, the undo
// lines it was answered with. A change of a design's own clears them, as a new step has no redo
// after it; the workspace's key hears of no change, and the board refuses a redo one has passed.

/** How many lines it keeps: the oldest go first. */
export const STEPS_KEPT = 50

export const Steps = Schema.Struct({
	/** an undo or a redo is on its way: the next press waits for it, or both would take one line */
	busy: Schema.Boolean,
	/** the undo lines this page was answered with, newest last: ⌘⇧Z undoes the newest */
	redo: Schema.Array(Schema.Int),
})
export type Steps = typeof Steps.Type

export const NO_STEPS: Steps = { busy: false, redo: [] }

/** The steps after Back, forward or a reload: an undo or redo that was on its way is not. */
export const stepsAtRest = (steps: Steps): Steps => ({ ...steps, busy: false })

/** The line ⌘⇧Z undoes: the newest undo, or none. */
export const redoLine = (steps: Steps): number | undefined => steps.redo.at(-1)

const without = (lines: ReadonlyArray<number>, seq: number | null) =>
	seq === null ? lines : lines.filter((line) => line !== seq)

// a line the page was answered with once is kept once, so a retried answer adds nothing
const pushed = (lines: ReadonlyArray<number>, line: number | undefined) =>
	line === undefined || lines.includes(line) ? lines : [...lines, line].slice(-STEPS_KEPT)

/**
 * The steps once an undo or a redo is answered. The line a redo went by (`from`) is gone, done or
 * refused; the line an undo wrote, if the board named one, is the next to redo. A board from before
 * names none: then there is nothing more to redo.
 */
export const afterStep = (
	steps: Steps,
	answer: {
		readonly by: "undo" | "redo"
		readonly from: number | null
		readonly done: boolean
		readonly line?: number | undefined
	},
): Steps => ({
	busy: false,
	redo:
		answer.by === "undo"
			? pushed(steps.redo, answer.done ? answer.line : undefined)
			: without(steps.redo, answer.from),
})

/** A change of the page's own: nothing is left to redo. */
export const cleared = (steps: Steps): Steps => ({ ...steps, redo: [] })
