import type { ShellShortcut } from "../ui/uicontext/components/AppShell.ts"
import type { KeymapEntry } from "../ui/uicontext/components/RecordKeys.ts"

/** A key pressed on the canvas, as the stage tells of it. */
export interface Pressed {
	readonly key: string
	/** the key's place on the keyboard, the same whatever the layout or the modifiers */
	readonly code: string
	/** ⌘ on a Mac, Ctrl elsewhere */
	readonly mod: boolean
	readonly shift: boolean
	readonly alt: boolean
}

/** What a key on the canvas asks the page to do. */
export type DesignAction =
	| "group"
	| "ungroup"
	| "copyStyles"
	| "pasteStyles"
	| "toggleHidden"
	| "toggleLocked"
	| "forward"
	| "back"
	| "delete"
	| "deselect"
	| "zoomIn"
	| "zoomOut"
	| "zoomReset"
	| "fitAll"
	| "fitSelected"
	| "editPoints"
	| "addFrame"
	| "addText"
	| "addBox"
	| "addEllipse"
	| "nudgeLeft"
	| "nudgeRight"
	| "nudgeUp"
	| "nudgeDown"
	| "align"
	| "opacity"

/** The modifiers exactly: those named held, the rest not. */
const held =
	(mod: boolean, shift: boolean, alt: boolean) =>
	(pressed: Pressed): boolean =>
		pressed.mod === mod && pressed.shift === shift && pressed.alt === alt

const plain = held(false, false, false)

/** The letter alt aligns by, how, and in words: the edges, then the middles. */
export const ALIGN_KEYS = [
	["a", "left", "Align left edges"],
	["d", "right", "Align right edges"],
	["w", "top", "Align top edges"],
	["s", "bottom", "Align bottom edges"],
	["h", "center", "Align centers, side to side"],
	["v", "middle", "Align middles, top to bottom"],
] as const

interface Binding {
	/** as the shortcuts list spells them: "mod+alt+g" */
	readonly keys: string
	readonly label: string
	/** what the canvas does for it; none for keys said elsewhere (the browser's copy, the rows' F2) */
	readonly action?: DesignAction
	readonly matches?: (pressed: Pressed) => boolean
}

/**
 * Every key on a design, once: what the shortcuts list says of it and, for those the canvas
 * hears, how it is matched and what it asks. The list and the canvas read the same table, so
 * neither says a key the other doesn't do.
 */
const BINDINGS: ReadonlyArray<Binding> = [
	{ keys: "mod+z", label: "Undo the last change" },
	{ keys: "mod+shift+z", label: "Redo" },
	{ keys: "mod+d", label: "Duplicate the selected layer" },
	{ keys: "mod+c", label: "Copy the selected layer as HTML" },
	{ keys: "mod+x", label: "Cut the selected layer" },
	{ keys: "mod+v", label: "Paste HTML, a picture or words" },
	{
		keys: "mod+alt+c",
		label: "Copy the selected layer's styles",
		action: "copyStyles",
		matches: (pressed) => held(true, false, true)(pressed) && pressed.code === "KeyC",
	},
	{
		keys: "mod+alt+v",
		label: "Paste styles onto the selected layers",
		action: "pasteStyles",
		matches: (pressed) => held(true, false, true)(pressed) && pressed.code === "KeyV",
	},
	{
		keys: "mod+alt+g",
		label: "Group the selected layers in a frame",
		action: "group",
		matches: (pressed) => held(true, false, true)(pressed) && pressed.code === "KeyG",
	},
	{
		keys: "shift+a",
		label: "Stack the selected layers in a frame that lays them out",
		action: "group",
		matches: (pressed) => held(false, true, false)(pressed) && pressed.code === "KeyA",
	},
	...ALIGN_KEYS.map(([letter, , label]) => ({
		keys: `alt+${letter}`,
		label,
		action: "align" as const,
		matches: (pressed: Pressed) =>
			held(false, false, true)(pressed) && pressed.code === `Key${letter.toUpperCase()}`,
	})),
	{
		keys: "1",
		label: "Opacity: 1 is 10%, each digit its tenth",
		action: "opacity",
		matches: (pressed) => plain(pressed) && /^Digit[1-9]$/u.test(pressed.code),
	},
	{
		keys: "0",
		label: "Opacity: all of it",
		action: "opacity",
		matches: (pressed) => plain(pressed) && pressed.code === "Digit0",
	},
	{
		keys: "mod+shift+g",
		label: "Ungroup the selected frame",
		action: "ungroup",
		matches: (pressed) => held(true, true, false)(pressed) && pressed.code === "KeyG",
	},
	{
		keys: "mod+shift+h",
		label: "Hide or show the selected layer",
		action: "toggleHidden",
		matches: (pressed) => held(true, true, false)(pressed) && pressed.code === "KeyH",
	},
	{
		keys: "mod+shift+l",
		label: "Lock or unlock the selected layer",
		action: "toggleLocked",
		matches: (pressed) => held(true, true, false)(pressed) && pressed.code === "KeyL",
	},
	{
		keys: "f",
		label: "Add a frame",
		action: "addFrame",
		matches: (pressed) => plain(pressed) && pressed.code === "KeyF",
	},
	{
		keys: "t",
		label: "Add a text in the selected frame",
		action: "addText",
		matches: (pressed) => plain(pressed) && pressed.code === "KeyT",
	},
	{
		keys: "r",
		label: "Add a rectangle in the selected frame",
		action: "addBox",
		matches: (pressed) => plain(pressed) && pressed.code === "KeyR",
	},
	{
		keys: "o",
		label: "Add an ellipse in the selected frame",
		action: "addEllipse",
		matches: (pressed) => plain(pressed) && pressed.code === "KeyO",
	},
	{ keys: "p", label: "Draw a path with the pen" },
	{
		keys: "enter",
		label: "Move the points of the selected drawing",
		action: "editPoints",
		matches: (pressed) => plain(pressed) && pressed.key === "Enter",
	},
	...(
		[
			["left", "nudgeLeft"],
			["right", "nudgeRight"],
			["up", "nudgeUp"],
			["down", "nudgeDown"],
		] as const
	).map(([way, action]) => ({
		keys: way,
		label: `Move the selected layer ${way} a pixel, or ten with shift, when it is placed by offsets`,
		action,
		matches: (pressed: Pressed) =>
			!pressed.mod &&
			!pressed.alt &&
			pressed.key === `Arrow${way[0]?.toUpperCase()}${way.slice(1)}`,
	})),
	{
		keys: "]",
		label: "Move the selected layer forward among the layers beside it",
		action: "forward",
		matches: (pressed) => !pressed.mod && pressed.key === "]",
	},
	{
		keys: "[",
		label: "Move the selected layer back among the layers beside it",
		action: "back",
		matches: (pressed) => !pressed.mod && pressed.key === "[",
	},
	{
		keys: "backspace",
		label: "Delete the selected layers",
		action: "delete",
		matches: (pressed) =>
			plain(pressed) && (pressed.key === "Backspace" || pressed.key === "Delete"),
	},
	{
		keys: "escape",
		label: "Select nothing",
		action: "deselect",
		matches: (pressed) => plain(pressed) && pressed.key === "Escape",
	},
	{
		keys: "mod+=",
		label: "Zoom in",
		action: "zoomIn",
		matches: (pressed) =>
			pressed.mod && !pressed.alt && (pressed.key === "=" || pressed.key === "+"),
	},
	{
		keys: "mod+-",
		label: "Zoom out",
		action: "zoomOut",
		matches: (pressed) => pressed.mod && !pressed.alt && pressed.key === "-",
	},
	{
		keys: "mod+0",
		label: "Zoom to 100%",
		action: "zoomReset",
		matches: (pressed) => pressed.mod && !pressed.alt && pressed.key === "0",
	},
	{
		keys: "shift+1",
		label: "Fit every frame",
		action: "fitAll",
		matches: (pressed) => held(false, true, false)(pressed) && pressed.code === "Digit1",
	},
	{
		keys: "shift+2",
		label: "Fit the selected layer",
		action: "fitSelected",
		matches: (pressed) => held(false, true, false)(pressed) && pressed.code === "Digit2",
	},
	{ keys: "f2", label: "Rename the layer whose row has focus" },
]

/** What the keys do on a design, as ⌘/ lists them under the frame's own. */
export const DESIGN_KEYS: ReadonlyArray<ShellShortcut> = BINDINGS.map(({ keys, label }) => ({
	keys,
	label,
}))

/** What a key pressed on the canvas asks for, if anything. */
export const actionOf = (pressed: Pressed): DesignAction | undefined =>
	BINDINGS.find((binding) => binding.matches?.(pressed) === true)?.action

/** The keys that add a layer, and those that move around the canvas: the rest act on layers. */
const ADDING: ReadonlySet<string> = new Set(["f", "t", "r", "o", "p"])
const VIEWING: ReadonlySet<DesignAction | undefined> = new Set<DesignAction | undefined>([
	"zoomIn",
	"zoomOut",
	"zoomReset",
	"fitAll",
	"fitSelected",
])

/** The design's keys as ? shows them, in parts, read from the same table the canvas acts on. */
export const DESIGN_PARTS: ReadonlyArray<{
	readonly heading: string
	readonly entries: ReadonlyArray<KeymapEntry>
}> = [
	{ heading: "Add", test: (binding: Binding) => ADDING.has(binding.keys) },
	{
		heading: "Layers",
		test: (binding: Binding) => !ADDING.has(binding.keys) && !VIEWING.has(binding.action),
	},
	{ heading: "The canvas", test: (binding: Binding) => VIEWING.has(binding.action) },
].map(({ heading, test }) => ({
	heading,
	entries: BINDINGS.flatMap((binding) =>
		test(binding) ? [{ keys: [binding.keys], does: binding.label }] : [],
	),
}))
