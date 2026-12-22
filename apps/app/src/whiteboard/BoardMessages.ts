import { Box } from "@kira/board/SketchGeometry"
import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import {
	ArrowHead,
	FillStyle,
	Shape,
	VerticalAlign,
} from "../ui/uicontext/components/canvas/Scene.ts"
import type { CanvasCommand } from "../ui/uicontext/components/canvas/Scene.ts"
import { PasteAsk } from "../ui/uicontext/components/canvas/PasteAsk.ts"
import { ContextMenuState } from "../ui/uicontext/components/ContextMenu.ts"
import {
	CanvasTool,
	CanvasViewportEvents,
	DrawStyle,
} from "../ui/uicontext/components/canvas/Viewport.ts"
import type { ArrangeAction } from "../ui/uicontext/components/whiteboard/StylePanel.ts"
import { HeldFile } from "../kira/Messages.ts"
import { Choices, SomeChoices } from "./Choices.ts"
import { SheetName } from "./Sheets.ts"

// What a whiteboard's editor hears, from its canvas, its bars and the work it sends out, and
// what it says to the page that holds it.

/** What an arrange button asks, as the canvas's own command. */
export const COMMANDS: Partial<Record<ArrangeAction, CanvasCommand>> = {
	back: "back",
	backward: "backward",
	forward: "forward",
	front: "front",
	duplicate: "duplicate",
	delete: "delete",
	group: "group",
	ungroup: "ungroup",
	lock: "lock",
}

/** A pick in the look's panel, as the panel says it. */
export const LookPick = Schema.Union([
	Schema.TaggedStruct("stroke", { color: Schema.String }),
	Schema.TaggedStruct("background", { color: Schema.NullOr(Schema.String) }),
	Schema.TaggedStruct("fillStyle", { fillStyle: FillStyle }),
	Schema.TaggedStruct("strokeWidth", { width: Schema.Finite }),
	Schema.TaggedStruct("dash", { dash: DrawStyle.fields.dash }),
	Schema.TaggedStruct("font", { font: Schema.String }),
	Schema.TaggedStruct("fontSize", { size: Schema.Finite }),
	Schema.TaggedStruct("route", { route: DrawStyle.fields.route }),
	Schema.TaggedStruct("startHead", { head: ArrowHead }),
	Schema.TaggedStruct("endHead", { head: ArrowHead }),
	Schema.TaggedStruct("sticky", { color: Schema.String }),
	Schema.TaggedStruct("opacity", { opacity: Schema.Finite }),
	Schema.TaggedStruct("roughness", { roughness: Schema.Finite }),
	Schema.TaggedStruct("edges", { edges: Schema.Literals(["sharp", "round"]) }),
	Schema.TaggedStruct("align", { align: Schema.Literals(["left", "center", "right"]) }),
	Schema.TaggedStruct("valign", { valign: VerticalAlign }),
])

/** What an arrange button asks. */
const Arrange = Schema.Literals([
	"back",
	"backward",
	"forward",
	"front",
	"left",
	"hcenter",
	"right",
	"top",
	"vcenter",
	"bottom",
	"distribute-x",
	"distribute-y",
	"duplicate",
	"delete",
	"group",
	"ungroup",
	"lock",
])

/** A picture of the board copied from the right-click menu: as a PNG, or as an SVG's text. */
const PictureWay = Schema.Literals(["png", "svg"])
type PictureWay = typeof PictureWay.Type

/**
 * The screen the board is on. A phone's look is a sheet over its tools, open or put away; a wide
 * screen keeps the look beside the board, with nothing to open.
 */
export const Screen = UiSchema.TaggedEnum({
	Wide: {},
	Phone: { look: Schema.Literals(["away", "open"]) },
})
export type Screen = typeof Screen.Type

export const BoardMessage = UiSchema.TaggedEnum({
	RequestedCanvas: { event: CanvasViewportEvents },
	PickedTool: { tool: CanvasTool },
	ToggledToolLock: {},
	/** the board put in a mode to look at it in, or back out of it */
	ToggledMode: { mode: Schema.Literals(["zen", "view"]) },
	/** the board is as narrow as a phone, or no longer */
	MeasuredWidth: { narrow: Schema.Boolean },
	/** a font of the board's has come: what was measured in its stand-in is measured again */
	FontsArrived: {},
	/** what this person chose for every board, as this browser remembers */
	ReadChoices: { choices: Choices },
	/** a phone's Style button: its look opens over the tools, or is put away */
	ToggledLook: {},
	/** the board itself was touched */
	TouchedBoard: {},
	/** a zoom picked in the main menu */
	ClickedZoom: { value: Schema.Literals(["fit", "selection"]) },
	/** the keys asked for, from the main menu or the button in the corner */
	ClickedHelp: {},
	/** a setting picked in the menu: what this person likes from now on */
	Chose: { more: SomeChoices },
	/** what the board is drawn on, for everyone, picked in the main menu */
	PickedBackground: { background: SheetName },
	/** S or G: the stroke's colors, or the background's, open or close */
	PressedPaletteKey: { opens: Schema.Literals(["stroke", "background"]) },
	PickedStyle: { pick: LookPick, group: Schema.optional(Schema.String) },
	/** Mod+Alt+C: the look of the picked shape is copied, to put on others */
	PressedCopyLook: {},
	/** Mod+Alt+V: the look copied is put on the picked shapes */
	PressedPasteLook: {},
	PickedArrange: { action: Arrange },
	/** the canvas's menu asks to open, with its submenu, or to close */
	ChangedMenu: { menu: ContextMenuState },
	/** Paste picked in the menu: the clipboard is read */
	ClickedPaste: {},
	/** what the clipboard held, for the canvas to put down */
	ReadClipboard: { what: PasteAsk.fields.what },
	ClickedUndo: {},
	/** every locked shape is unlocked: the only way back to one, since it can't be picked */
	ClickedUnlockAll: {},
	/** every hidden shape is shown again: a hidden one can't be picked to show it */
	/** the line picked is opened for its points to be changed, from the panel or the menu */
	ClickedEditLine: {},
	/** the picture picked is opened to be cropped, from the panel */
	ClickedCrop: {},
	ClickedShowHidden: {},
	/** a picture chosen for the image tool */
	PickedPicture: { file: Schema.instanceOf(globalThis.File) },
	/** where the canvas draws it from until it is kept, and its own size, or that it could not be opened */
	ReadPicture: {
		...HeldFile.fields,
		upload: Schema.Int,
		size: Schema.NullOr(
			Schema.Union([
				Schema.Literal("placed"),
				Schema.Struct({ w: Schema.Finite, h: Schema.Finite }),
			]),
		),
	},
	/** a picture was kept with the whiteboard, or could not be */
	Stored: {
		upload: Schema.NullOr(Schema.Int),
		preview: Schema.String,
		file: Schema.NullOr(Schema.String),
		reason: Schema.NullOr(Schema.String),
	},
	Opened: {},
	/** the board, or what is picked on it, copied as a picture */
	ClickedPicture: { way: PictureWay },
	/** the board saved as a file, and one opened onto it: picked, or let go at a place on the canvas's screen */
	ClickedSaveFile: {},
	ClickedOpenFile: {},
	/** what is picked put in the workspace's library; the library opened or closed beside the board; an item of it picked */
	ClickedAddToLibrary: {},
	ToggledLibrary: {},
	PickedItem: { shapes: Schema.Array(Shape) },
	/** words looked for on the board: the field opened, or the caret back in it, typed in, a step to another match, closed */
	OpenedFind: {},
	ReadiedFind: {},
	TypedFind: { words: Schema.String },
	SteppedFind: { by: Schema.Literals([1, -1]) },
	ClosedFind: {},
	PickedFile: { file: Schema.instanceOf(globalThis.File) },
	ReadFile: {
		shapes: Schema.Array(Shape),
		/** what is said of it, when not all of it could come */
		said: Schema.NullOr(Schema.String),
		at: Schema.NullOr(Schema.Struct({ x: Schema.Finite, y: Schema.Finite })),
	},
	/** something done in the background went well, or did not: said on the page */
	Noted: { ok: Schema.Boolean, title: Schema.String },
	/** Export image was asked for, and its dialog closed again */
	OpenedExport: {},
	ClosedExport: {},
	/** a shape's link: its field was asked for, saved, taken off, or closed */
	OpenedLink: {},
	SavedLink: { address: Schema.String },
	RemovedLink: {},
	ClosedLink: {},
	/** the address of the one shape picked was asked for, from its menu */
	ClickedCopyLink: {},
	/** a picture chosen in the dialog: where it goes, its drawing and its size */
	Exported: {
		to: Schema.Literals(["png", "svg", "clipboard"]),
		svg: Schema.String,
		w: Schema.Finite,
		h: Schema.Finite,
		scale: Schema.Finite,
	},
	Pictured: { how: Schema.Literals(["saved", "copied"]), ok: Schema.Boolean },
	ClickedRedo: {},
	/** the board's scene, read again */
	Told: {},
	/** the board refused a step of this person's: the canvas shows the board's scene */
	Refused: {},
	/** a shape was asked for from outside: it is picked */
	Shown: { ids: Schema.Array(Schema.String) },
})

export const BoardEvents = UiSchema.TaggedEnum({
	/** where this person points on the board, in its own measure, null off it; and whether they draw with the laser there */
	Pointed: {
		at: Schema.NullOr(Schema.Struct({ x: Schema.Finite, y: Schema.Finite })),
		laser: Schema.Boolean,
	},
	/** the part of the board in view changed: by this person, by whom they follow, or by the window's size */
	Showed: { view: Box, by: Schema.Literals(["person", "follow", "size"]) },
	/** a picture of the board was saved or copied, or could not be */
	Pictured: { how: Schema.Literals(["saved", "copied"]), ok: Schema.Boolean },
	/** a picture could not be put on the board, and why */
	Refused: { reason: Schema.String },
	/** something to say that is over: a file saved or opened, or that could not be */
	Noted: { ok: Schema.Boolean, title: Schema.String },
	/** the shapes picked changed */
	Selected: { ids: Schema.Array(Schema.String) },
	/** the address that opens the board at the shapes picked was asked for: the board's own with none */
	AskedLink: { shapes: Schema.Array(Schema.String) },
	/** a comment's pin was pressed */
	OpenedPin: { id: Schema.String },
	/** one step of this person's, as the changes that make it on the board */
	Changed: { changes: Schema.Array(Schema.Json) },
	/** someone else took away the shape this person was typing in: the words typed, never kept */
	LostWords: { text: Schema.String },
})
