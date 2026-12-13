import type { CanvasState } from "../ui/uicontext/components/canvas/Editor.ts"
import type { CanvasTool } from "../ui/uicontext/components/canvas/Viewport.ts"

// What picking a tool does to a whiteboard's canvas.

/** The tools that work on what is picked or only move the view: the selection stays with them. */
const KEEPS: ReadonlySet<string> = new Set(["select", "hand"])

/**
 * The canvas with a tool picked. A tool that draws lets go of what was picked: the handles of a
 * shape still selected would take the press, so an arrow started on the edge of the box just
 * drawn sized the box instead of being drawn.
 */
export const withTool = (canvas: CanvasState, tool: CanvasTool): CanvasState => ({
	...canvas,
	tool,
	selection: KEEPS.has(tool) ? canvas.selection : [],
})

/**
 * What the Undo button says of itself. A person's steps are let go when someone else changes
 * the board (going back to a whole earlier scene would take the other's work away); a button
 * gone dead for that says so, until there is a step of theirs to take back again.
 */
export const undoTitle = (letGo: boolean, can: boolean): string =>
	letGo && !can
		? "Undo: someone else changed the board, so there is no step of yours to take back"
		: "Undo"
