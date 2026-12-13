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
