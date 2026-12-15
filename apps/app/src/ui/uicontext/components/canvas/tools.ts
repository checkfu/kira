import type { toolbarLabels } from "../locale/en/toolbar.ts"
import type { CanvasTool } from "./Viewport.core.ts"

// A canvas's tools, for every host's toolbar: how they group, their names, shortcuts and icons.

type LabelKey = keyof typeof toolbarLabels

export interface ToolbarTool {
	readonly tool: CanvasTool
	readonly label: LabelKey
	/** "v", "shift+l" */
	readonly shortcut?: string
}

export interface ToolbarGroup {
	readonly id: string
	/** the first is shown until another in the group is used */
	readonly tools: ReadonlyArray<ToolbarTool>
}

/** Each tool's icon, as path data on a 24 grid. */
export const toolIconPaths: Record<CanvasTool, string> = {
	select: "M5 3l14 8-6 1.5L10 19z",
	hand: "M8 13V5.5a1.5 1.5 0 0 1 3 0V12m0-6.5v-1a1.5 1.5 0 0 1 3 0V12m0-6.5a1.5 1.5 0 0 1 3 0V13m0-4.5a1.5 1.5 0 0 1 3 0V15a6 6 0 0 1-6 6h-1.5a6 6 0 0 1-5-2.7L5 14.6a1.5 1.5 0 0 1 2.4-1.8L8 13.6",
	frame: "M8 3v18M16 3v18M3 8h18M3 16h18",
	rect: "M4 5h16v14H4z",
	ellipse: "M21 12a9 7 0 1 1-18 0 9 7 0 0 1 18 0Z",
	line: "M5 19 19 5",
	arrow: "M5 19 19 5m0 0h-8m8 0v8",
	text: "M5 6V4h14v2M12 4v16m-3 0h6",
	sticky: "M5 4h14v10l-6 6H5zM13 20v-6h6",
	pen: "M3 21c3-1 5-3 6-6l8-8a2.1 2.1 0 0 0-3-3l-8 8c-3 1-5 3-6 6zM14 4l3 3",
	highlighter: "m9 11-6 6v3h9l3-3m-6-6 7-7 6 6-7 7m-6-6 6 6",
	eraser: "M7 21h10M5 15l9.5-9.5a2.1 2.1 0 0 1 3 0l2 2a2.1 2.1 0 0 1 0 3L12 18H8z",
	comment: "M4 5h16v11H9l-5 4z",
	laser:
		"M12 12h.01M12 3v3m0 12v3M3 12h3m12 0h3M5.6 5.6l2.1 2.1m8.6 8.6 2.1 2.1M5.6 18.4l2.1-2.1m8.6-8.6 2.1-2.1",
	diamond: "M12 3l9 9-9 9-9-9z",
	image: "M4 5h16v14H4zm0 11 5-5 4 4 3-3 4 4M15 9h.01",
	path: "M12 19l7-7 3 3-7 7zM18 13l-1.5-7.5L2 2l3.5 14.5L13 18zM2 2l7.6 7.6M11 13a2 2 0 1 0 0-4 2 2 0 0 0 0 4",
}

/** The usual tools of a design editor. */
export const designTools: ReadonlyArray<ToolbarGroup> = [
	{
		id: "pointer",
		tools: [
			{ tool: "select", label: "toolbar.move", shortcut: "v" },
			{ tool: "hand", label: "toolbar.hand", shortcut: "h" },
		],
	},
	{ id: "frame", tools: [{ tool: "frame", label: "toolbar.frame", shortcut: "f" }] },
	{
		id: "shape",
		tools: [
			{ tool: "rect", label: "toolbar.rectangle", shortcut: "r" },
			{ tool: "ellipse", label: "toolbar.ellipse", shortcut: "o" },
			{ tool: "line", label: "toolbar.line", shortcut: "l" },
			{ tool: "arrow", label: "toolbar.arrow", shortcut: "shift+l" },
		],
	},
	{
		id: "pen",
		tools: [
			{ tool: "path", label: "toolbar.pen", shortcut: "p" },
			{ tool: "pen", label: "toolbar.pencil", shortcut: "shift+p" },
		],
	},
	{ id: "text", tools: [{ tool: "text", label: "toolbar.text", shortcut: "t" }] },
	{ id: "comment", tools: [{ tool: "comment", label: "toolbar.comment", shortcut: "c" }] },
]

/** The usual tools of a whiteboard. */
export const boardTools: ReadonlyArray<ToolbarGroup> = [
	{
		id: "pointer",
		tools: [
			{ tool: "select", label: "toolbar.select", shortcut: "v" },
			{ tool: "hand", label: "toolbar.hand", shortcut: "h" },
		],
	},
	{
		id: "pen",
		tools: [
			{ tool: "pen", label: "toolbar.pen", shortcut: "p" },
			{ tool: "highlighter", label: "toolbar.highlighter", shortcut: "shift+p" },
		],
	},
	{ id: "eraser", tools: [{ tool: "eraser", label: "toolbar.eraser", shortcut: "e" }] },
	{ id: "sticky", tools: [{ tool: "sticky", label: "toolbar.stickyNote", shortcut: "s" }] },
	{
		id: "shape",
		tools: [
			{ tool: "rect", label: "toolbar.rectangle", shortcut: "r" },
			{ tool: "ellipse", label: "toolbar.ellipse", shortcut: "o" },
		],
	},
	{
		id: "connector",
		tools: [
			{ tool: "arrow", label: "toolbar.arrow", shortcut: "shift+l" },
			{ tool: "line", label: "toolbar.line", shortcut: "l" },
		],
	},
	{ id: "text", tools: [{ tool: "text", label: "toolbar.text", shortcut: "t" }] },
	{ id: "frame", tools: [{ tool: "frame", label: "toolbar.frame", shortcut: "f" }] },
	{ id: "laser", tools: [{ tool: "laser", label: "toolbar.laserPointer", shortcut: "k" }] },
]
