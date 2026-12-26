import type { AlignEdge, CanvasCommand } from "../canvas/Scene.ts"
import { alignKeys, commandKeys, toolKeys } from "../canvas/Viewport.core.ts"
import type { KeymapEntry } from "../RecordKeys.ts"
import { PALETTE_KEYS } from "./palette.ts"
import { boardTools, extraTools } from "./Toolbar.ts"

// A whiteboard's keys, for its part of the keys sheet. Each list is read from the table the canvas
// acts on, so the sheet says what the keys do; only the words are written here.

const COMMAND_WORDS: Readonly<Record<CanvasCommand, string>> = {
	delete: "Delete",
	duplicate: "Duplicate",
	group: "Group",
	ungroup: "Ungroup",
	frame: "Put in a frame",
	forward: "Bring forward",
	backward: "Send backward",
	front: "Bring to front",
	back: "Send to back",
	hide: "Hide",
	lock: "Lock or unlock",
	"flip-x": "Flip across",
	"flip-y": "Flip up and down",
}

const ALIGN_WORDS: Readonly<Record<AlignEdge, string>> = {
	left: "Align left edges",
	hcenter: "Align centres across",
	right: "Align right edges",
	top: "Align top edges",
	vcenter: "Align centres up and down",
	bottom: "Align bottom edges",
}

/** Keys that do one thing, gathered: Backspace and Delete both delete. */
const gathered = <A extends string>(
	table: Readonly<Record<string, A>>,
	words: Readonly<Record<A, string>>,
): ReadonlyArray<KeymapEntry> => {
	const keys = new Map<A, Array<string>>()
	for (const [key, does] of Object.entries(table)) {
		keys.set(does, [...(keys.get(does) ?? []), key])
	}
	return [...keys].map(([does, all]) => ({ keys: all, does: words[does] }))
}

/** Each tool: its digit and its letter, as the toolbar shows them. */
export const WHITEBOARD_TOOLS: ReadonlyArray<KeymapEntry> = [...boardTools, ...extraTools].flatMap(
	(tool) => {
		// a plain letter before one held with Shift
		const letters = Object.entries(toolKeys)
			.flatMap(([key, picks]) => (picks === tool.tool ? [key] : []))
			.toSorted((a, b) => a.length - b.length)
		const keys = [...(tool.digit === undefined ? [] : [tool.digit]), ...letters]
		return keys.length === 0 ? [] : [{ keys, does: tool.label }]
	},
)

/** What works on the picked shapes. */
export const WHITEBOARD_SHAPES: ReadonlyArray<KeymapEntry> = [
	{ keys: ["enter"], does: "With a tool: place its shape in the middle" },
	{ keys: ["enter"], does: "Type its words, or crop a picture; with none picked, pick the first" },
	{ keys: ["tab", "shift+tab"], does: "Pick the next shape, the one before" },
	{ keys: ["mod+c", "mod+x", "mod+v"], does: "Copy, cut, paste" },
	{ keys: ["mod+k"], does: "Add or change the link on the picked shape" },
	{ keys: ["mod+shift+,", "mod+shift+."], does: "Make the words smaller, larger" },
	...gathered(commandKeys, COMMAND_WORDS),
	{ keys: ["arrowleft", "arrowright", "arrowup", "arrowdown"], does: "Nudge; with Shift, further" },
	{
		keys: ["mod+arrowleft", "mod+arrowright", "mod+arrowup", "mod+arrowdown"],
		does: "Join a new shape on that side; again for one more; made when you let go",
	},
	{
		keys: ["alt+arrowleft", "alt+arrowright", "alt+arrowup", "alt+arrowdown"],
		does: "Go to the shape joined on that side",
	},
	...gathered(alignKeys, ALIGN_WORDS),
	...PALETTE_KEYS.map(({ key, does }) => ({ keys: [key], does })),
	{ keys: ["alt+shift+h", "alt+shift+v"], does: "Space evenly, across or up and down" },
	{ keys: ["mod+a"], does: "Pick everything" },
	{ keys: ["escape"], does: "Back to Select; then the group they are in; then nothing" },
]

/** Moving around the board, and taking a step back. */
export const WHITEBOARD_VIEW: ReadonlyArray<KeymapEntry> = [
	{ keys: ["shift+1"], does: "Zoom to fit everything" },
	{ keys: ["shift+2", "shift+3"], does: "Zoom to the picked shapes" },
	{ keys: ["shift+0", "mod+0"], does: "Zoom to 100%" },
	{ keys: ["mod+=", "mod+-"], does: "Zoom in, zoom out" },
	{ keys: ["mod+'"], does: "Show the grid, and land on it; hold Ctrl/Cmd to go free" },
	{ keys: ["alt+s"], does: "Snap to objects, or stop" },
	{ keys: ["space"], does: "Hold and drag to move around" },
	{ keys: ["mod+z"], does: "Undo" },
	{ keys: ["mod+shift+z"], does: "Redo" },
	{ keys: ["?"], does: "Show these keys" },
]
