import { STATES } from "@kira/board/States"
import { Labelling } from "./LabelVersion.ts"
import { Trial } from "./PresentChoices.ts"
import { Gone } from "./GoneUnder.ts"
import { SIZINGS } from "./Layers.ts"
import { Run } from "@kira/board/Runs"
import { CONSTRAINTS } from "./Constraints.ts"
import { SpacingPull } from "./SpacingHandles.ts"
import { Clipped } from "./ReadClipboard.ts"
import { ReadAs } from "./ReadLayers.ts"
import { PageRead } from "./StyledPage.ts"
import { ExportSetting, Format } from "./ExportSettings.ts"
import { ContextMenuState } from "../ui/uicontext/components/ContextMenu.ts"
import { CanvasHome, TextStyleValue } from "@kira/board/Designs"
import { UiSchema } from "effect/ui"
import { Schema } from "effect"
import { GestureSchema } from "./Drag.ts"
import { Places } from "./ViewKept.ts"
import { ALIGNMENTS, SPREADS, TIDY } from "./Align.ts"
import { BORDER_SIDES } from "./InspectorBorder.ts"
import { ORIENTATIONS } from "./Orient.ts"
import { MotionStep } from "@kira/board/Motion"
import { TOKEN_KINDS } from "@kira/board/TokenKinds"
import { Picked as PickedIcon } from "./IconPicker.ts"
import { SIDE_TABS } from "./SidePanel.ts"
import { Box, stageMessages } from "./StageTypes.ts"
import { SvgNotes } from "../Kira.ts"
import { Brought } from "../kira/DesignPictures.ts"
import { BroughtFont, FontsFrom } from "../kira/DesignFonts.ts"
import { PictureSpot } from "./Pictures.ts"
import { PasteWay } from "./PasteOn.ts"
import { PixelChoice } from "./Pixels.ts"
import { ScreenColorPicked } from "./ScreenColor.ts"
import { NameStep } from "./FileTitle.ts"
import { Shape } from "./Mode.ts"

// What a design's page hears: from its bars, its layer list, its canvas, its inspector and the
// board's answers.

/** What a tool adds. */
export const Kind = Shape

/**
 * Where a page points on a canvas: a place on one of its pages (none while the pointer is off
 * the stage), the layer selected there, and what it is dragging that layer to, if anything.
 */
export const CanvasPoint = Schema.Struct({
	page: Schema.String,
	x: Schema.NullOr(Schema.Finite),
	y: Schema.NullOr(Schema.Finite),
	layer: Schema.NullOr(Schema.String),
	gesture: Schema.optionalKey(Schema.NullOr(GestureSchema)),
	/** the part of the page in view there: left, top, width, height. An older page does not say */
	view: Schema.optionalKey(
		Schema.Tuple([Schema.Finite, Schema.Finite, Schema.Finite, Schema.Finite]),
	),
	/** what is being said at the pointer there: see CursorChat.ts */
	words: Schema.optionalKey(Schema.String),
})
export const TabPoint = Schema.Struct({
	from: Schema.String,
	tab: Schema.Finite,
	...CanvasPoint.fields,
})

/** The page's own messages. None has the name of one of the stage's: it would take its place. */
export const pageMessages = {
	PickedPage: { page: Schema.String },
	PickedLayer: { layer: Schema.String, shift: Schema.Boolean },
	/** whether this person's presses pick the deepest layer, as this browser keeps it */
	ReadDeepPick: { on: Schema.Boolean },
	ToggledDeepPick: {},
	/** whether this person's digits zoom, as this browser keeps it */
	ReadNumberZoom: { on: Schema.Boolean },
	ToggledNumberZoom: {},
	/** how far an arrow with shift goes: read, set in its settings, and those opened or closed */
	ReadFarNudge: { px: Schema.Finite },
	SetFarNudge: { px: Schema.Finite },
	ShownNudge: { open: Schema.Boolean },
	/** what this person turned off of the pixel grid and snapping to pixels, and one of them turned */
	ReadPixels: { off: Schema.Array(PixelChoice) },
	ToggledPixels: { choice: PixelChoice },
	/** the layout guides are hidden, or shown again */
	ToggledGuides: {},
	ToggledRulers: {},
	/** a guide dragged from a ruler, or one of the page's moved: where it is now (none over a ruler), and whether it is still held */
	DraggedGuide: {
		axis: Schema.Literals(["x", "y"]),
		was: Schema.NullOr(Schema.Finite),
		local: Schema.NullOr(Schema.Finite),
		live: Schema.Boolean,
	},
	ToggledPointers: {},
	ToggledPins: {},
	/** the selected frame's layout guides are these, as the text a layer keeps them in; "" for none */
	GuidesSet: { text: Schema.String },
	/** the comment tool picked, or put down when it was */
	ToggledComment: {},
	/** the place picked to comment on is commented on, or let go */
	LeftPlace: {},
	/** the panels around the canvas put away, or shown again: see Panels.ts */
	AskedPanels: { panels: Schema.Literals(["hidden", "minimal"]) },
	ShowedPanels: {},
	/** someone else here is followed, or no longer: their page and what they see of it */
	PressedPerson: { person: Schema.String },
	/** a bot at work is followed, or no longer: the frame it is in */
	PressedBot: { bot: Schema.String },
	StoppedFollowing: {},
	/** Escape with the focus off the canvas, as on the tool just pressed */
	PutToolAway: {},
	/** the view moved while others are here: they are told */
	ViewMoved: {},
	/** a page whoever is followed had gone to has been read here */
	LeaderPageRead: {},
	/** a few words at the pointer: begun, typed, and done with, by a key, by leaving them, or in time */
	PressedSay: {},
	SaidWords: { words: Schema.String },
	EndedWords: { by: Schema.Literals(["key", "leaving", "time"]) },
	/** the hand picked as the tool, or put down when it was */
	ToggledPan: {},
	/** the list of the layers under the pointer opened or closed */
	ChangedChoice: { menu: ContextMenuState },
	ClickedZoom: { direction: Schema.Literals([1, -1]) },
	/** add a layer of this kind where the selection says */
	ClickedAdd: { kind: Kind },
	ClickedAddFirst: {},
	/** a phone, which cannot draw, takes the design's link to where it can */
	ClickedCopyLink: {},
	/** Share's pick: a link to the file, the page shown or the layer picked */
	ClickedShareLink: { value: Schema.String },
	/** the frame size this browser last picked, and one picked from the list of them now */
	ReadPreset: { name: Schema.String },
	PickedPreset: { name: Schema.String },
	/** the stacking hint has been on screen long enough */
	HintSaid: {},
	/** a drawing's stroke width set in the inspector */
	Stroked: { width: Schema.String },
	/** the picked layers lined up on the outermost of them */
	Aligned: { how: Schema.Literals([...ALIGNMENTS, ...SPREADS, TIDY]) },
	/** the pen taken up, or put away */
	ToggledPen: {},
	/** I: a color off the screen, for what is selected */
	PressedEyedropper: {},
	PickedScreenColor: { picked: ScreenColorPicked },
	/** the pointer picked in the tools: the pen goes away */
	PickedSelect: {},
	/** a tool's letter, pressed with focus anywhere but in a field */
	PressedTool: { kind: Kind },
	Added: {
		layer: Schema.NullOr(Schema.String),
		reason: Schema.NullOr(Schema.String),
		/** layers someone deleted meanwhile, which hold what was added out of sight */
		gone: Schema.optional(Schema.Array(Gone)),
	},
	/** pictures were chosen to put in the selected frame */
	PickedPictures: { pictures: Schema.Array(Schema.instanceOf(globalThis.File)) },
	/** ⇧⌘K: choose pictures, as the picture tool does */
	PressedPlacePicture: {},
	/** pictures pasted, dropped or chosen were kept with the design, or not, to go to this spot */
	BroughtPictures: { brought: Schema.Array(Brought), spot: PictureSpot },
	/** the pictures a pasted page shows from elsewhere were kept, or not: now it can be pasted */
	BroughtForPaste: { html: Schema.String, home: CanvasHome, brought: Schema.Array(Brought) },
	/** a page's file was chosen, with what is beside it */
	PickedHtml: { files: Schema.Array(Schema.instanceOf(globalThis.File)) },
	/** Import HTML, in the File menu: choose one */
	PressedImportHtml: {},
	/** Import from the web, in the File menu and on an empty page: its dialog, open or not */
	ShownImportWeb: { open: Schema.Boolean },
	/** a page's style sheets were worked into it, or not; `near` as it was pasted */
	ReadHtml: { read: PageRead, near: Schema.NullOr(Schema.String) },
	/** a page with too many layers for one drawing was drawn in parts */
	DrewInParts: {
		layer: Schema.NullOr(Schema.String),
		refused: Schema.Finite,
		gone: Schema.optional(Schema.Array(Gone)),
	},
	/** layers copied in another design app were read, for that home; `near` as they were pasted */
	ReadLayers: {
		html: Schema.String,
		near: Schema.NullOr(Schema.String),
		home: CanvasHome,
		read: ReadAs,
	},
	Here: { people: Schema.Array(Schema.String) },
	/** someone changed this design: the workspace says so, not what */
	Nudged: {},
	Reread: {},
	/** an agent asked what an open page knows of this design, and this page is asked: see `DrawLook` */
	AskedLook: { look: Schema.String },
	LookDrawn: {},
	/** a bot changed this design, or said it is done: see AtWork.ts */
	BotWorked: {
		bot: Schema.String,
		name: Schema.String,
		mark: Schema.String,
		layers: Schema.Array(Schema.String),
		done: Schema.Boolean,
	},
	/** what a bot changed has been ringed long enough, or it has been quiet long enough */
	BotWaited: { bot: Schema.String, count: Schema.Int, quiet: Schema.Boolean },
	ReadCalmBots: { on: Schema.Boolean },
	ToggledCalmBots: {},
	/** the random part of the ids this page makes, picked once as it starts: see `PickMint` */
	PickedMint: { mint: Schema.String },
	/** it was said; nothing follows */
	Pointed: {},
	/** where someone else on this design points now; `at` is whatever their page sent */
	PointedBy: { from: Schema.String, tab: Schema.Finite, at: Schema.Unknown },
	/** ⌘B with a text picked: bold, or regular again */
	PressedBold: {},
	ClickedAddPage: {},
	/** save the selected layer as a picture file */
	ClickedExport: { as: Schema.Literals(["png", "html"]), scale: Schema.Literals([1, 2]) },
	/** how a layer is saved changed, in the Export section */
	ClickedSaveExports: {},
	ChangedExports: { layer: Schema.String, settings: Schema.Array(ExportSetting) },
	/** save every layer picked, each way the Export section lists */
	ClickedExportAll: {},
	/** the frames picked as the pages of one PDF */
	ClickedCombinedPdf: {},
	/** which formats this browser writes beside those all do */
	ReadFormats: { made: Schema.Array(Format) },
	/** the files asked for were saved, with what an SVG couldn't say; null when they were not */
	Exported: { notes: Schema.NullOr(SvgNotes) },
	/** copy the selected layer as HTML that stands alone where it is pasted */
	ClickedCopyHtml: {},
	/** what is picked leaves its frame's flow, staying where it is, or joins it again */
	ToggledAbsolute: {},
	/** the picked layers are sized another way along an axis */
	PickedSizing: { axis: Schema.Literals(["width", "height"]), as: Schema.Literals(SIZINGS) },
	/** the picked layers keep to something else of their frames along an axis */
	PickedConstraint: { axis: Schema.Literals(["x", "y"]), as: Schema.Literals(CONSTRAINTS) },
	/** a space in the selected flex frame was dragged on the canvas */
	SpacingPulled: { pull: SpacingPull },
	/** the selected frame holds its layers another way */
	PickedLayout: { as: Schema.Literals(["freeform", "flex", "grid"]) },
	/** the right-click menu's Copy and Paste: what their keys do */
	ClickedCopy: {},
	ClickedPaste: {},
	/** what the clipboard held, for that Paste; `near` is the frame it was asked over */
	ReadClipboard: {
		held: Clipped,
		near: Schema.NullOr(Schema.String),
		/** over the layers copied, or in place of those picked; absent for a plain paste */
		way: Schema.optional(PasteWay),
	},
	/** the picked picture, by itself */
	ClickedOpenImage: {},
	/** put the selected layer's picture on the clipboard as a PNG */
	ClickedCopyPng: {},
	/** copy the selected layer as code: a component in styles or in classes, or a drawing's SVG */
	ClickedCopyCode: { as: Schema.Literals(["react", "tailwind", "svg"]) },
	CopySettled: { title: Schema.String, copied: Schema.Boolean },
	/** a copy of the selected layer, beside it */
	ClickedDuplicate: {},
	MovedInto: { frame: Schema.String },
	NamedPage: { page: Schema.String, name: Schema.String },
	/** the color behind a page's layers is set, or with nothing written cleared */
	PaintedPage: { page: Schema.String, value: Schema.String },
	/** a page was named in its row, which was opened to rename it, or is closed (null) */
	RenamedPage: { page: Schema.String, name: Schema.String },
	RenamingPage: { page: Schema.NullOr(Schema.String) },
	/** a page was carried in the list onto another's row, to go above it or below it */
	MovedPage: {
		page: Schema.String,
		over: Schema.String,
		side: Schema.Literals(["above", "below"]),
	},
	/** copy a page with what is on it, straight after it */
	DuplicatedPage: { page: Schema.String },
	ClickedPresent: {},
	ClosedPresent: {},
	/** play this frame in place, or the one that holds what is picked */
	ClickedPlay: { frame: Schema.optional(Schema.String) },
	/** heard from the frame being played: where it is on the stage, a link followed, or its end */
	PlayPlaced: { box: Box },
	PlayFollowed: { frame: Schema.String },
	PlayBack: {},
	PlayStopped: {},
	TriedChoice: { trial: Schema.optional(Trial) },
	PressedPresentKey: { key: Schema.String },
	FollowedLink: { frame: Schema.String },
	Linked: { frame: Schema.String },
	SetToken: {
		name: Schema.String,
		value: Schema.NullOr(Schema.String),
	},
	/** a token's value in the mode the theme shows; "" keeps its default there */
	SetTokenInMode: { name: Schema.String, value: Schema.String },
	/** the theme shows the values of a mode; null, the default ones */
	PickedThemeMode: { mode: Schema.NullOr(Schema.String) },
	AddedMode: {},
	/** the mode the theme shows takes another name, or with null goes */
	RenamedMode: { to: Schema.NullOr(Schema.String) },
	/** the presented frame is drawn in a mode; undefined, as it is */
	TriedMode: { mode: Schema.optional(Schema.String) },
	/** the presented frame is shown at a width; undefined, at its own */
	TriedWidth: { width: Schema.optional(Schema.Finite) },
	AddedToken: { kind: Schema.Literals(TOKEN_KINDS.map((each) => each.kind)) },
	/** a token given another name, everything that names it following */
	RenamedToken: { from: Schema.String, to: Schema.String },
	/** a color of what is picked becomes a token, and everything picked that uses it names it */
	NamedColor: { color: Schema.String },
	CopiedToken: { name: Schema.String },
	/** what a token is for is being written; null when that is given up */
	DescribingToken: { name: Schema.NullOr(Schema.String) },
	DescribedToken: { name: Schema.String, words: Schema.String },
	/** the tokens as CSS, to the clipboard and from it: null when the browser would not say */
	CopiedTheme: {},
	PressedPasteTheme: {},
	PastedTheme: { css: Schema.NullOr(Schema.String) },
	/** what the side shows: the pages and layers, or the theme */
	/** an icon pressed beside the canvas, as the HTML that draws it */
	PutIcon: { html: Schema.String },
	SwappedIcon: { icon: PickedIcon },
	PickedSideTab: { tab: Schema.Literals(SIDE_TABS) },
	/** the sidebar's column: the list of designs was asked for in the design's place, or the design again */
	// the way up from a design: its column shows the list of designs. The list has no way back
	ClickedUp: {},
	// a press on the open design in the list: it is opened, and the column shows its layers
	OpenedDesign: {},
	SearchedTheme: { query: Schema.String },
	PressedFindTheme: {},
	UsedTextStyle: { style: Schema.String },
	/** the picked layers play a motion: one of the design's, a preset, or a new one */
	UsedMotion: { name: Schema.String },
	SetMotion: { name: Schema.String, steps: Schema.Array(MotionStep) },
	MovedMotionStep: { name: Schema.String, index: Schema.Int, to: Schema.String },
	RenamedMotion: { from: Schema.String, to: Schema.String },
	/** the picked layer's motions are played once on the canvas */
	PressedPlayMotion: {},
	/** what a play came to: why nothing moved, or null */
	PlayedMotion: { reason: Schema.NullOr(Schema.String) },
	SetTextStyle: { name: Schema.String, value: Schema.NullOr(TextStyleValue) },
	AddedTextStyle: {},
	MadeTextStyle: {},
	/** the comments column was opened or closed */
	ClickedComments: {},
	/** a comment's layer was pressed in the comments: show and select it */
	OpenedComment: { id: Schema.String },
	/** the person no longer wants to comment on the selected layer */
	CanceledComment: {},
	/** the frames folded in the list of layers, as this browser keeps them for the design */
	ReadFolds: { folded: Schema.Array(Schema.String) },
	/** where this person last looked on each page of the file, as this browser kept it */
	ReadPlaces: { places: Places },
	ToggledFold: { frame: Schema.String },
	/** a layer was picked: its row is listed, whatever was folded */
	ShownPicked: { layer: Schema.String },
	/** a layer's row was opened to rename it, or closed (null) */
	RenamingLayer: { layer: Schema.NullOr(Schema.String) },
	/** a layer was given a name in its row */
	RenamedLayer: { layer: Schema.String, name: Schema.String },
	/** a step in renaming the design where its name stands (FileTitle.ts) */
	Naming: { step: NameStep },
	/** a layer is shown or hidden, locked or unlocked: as it is now, turned over */
	ToggledFlag: {
		layer: Schema.String,
		slot: Schema.Literals(["hidden", "locked", "opening"]),
	},
	/** an item of the zoom's menu: "in", "out", "fit", "selection", or a level such as "1" for 100% */
	PickedZoom: { value: Schema.String },
	Screened: { width: Schema.String, height: Schema.String },
	/** delete a page, with what is on it */
	RemovedPage: { page: Schema.String },
	/** show an earlier version of the canvas again */
	ClickedVersion: { mark: Schema.Int },
	AddedPage: { page: Schema.NullOr(Schema.String), reason: Schema.NullOr(Schema.String) },
	/** move the selected layer among the layers beside it: -1 back, 1 forward */
	/** one step, or with `end` all the way */
	Named: { name: Schema.String },
	Wrote: { content: Schema.String },
	/** the inspector's words for a text, as they are typed */
	Typed: { content: Schema.String },
	Styled: { props: Schema.Array(Schema.String), value: Schema.String },
	/** every picked layer takes these styles; "" clears one */
	Dressed: { styles: Schema.Array(Schema.Tuple([Schema.String, Schema.String])) },
	/** every picked layer turns a quarter or flips: see Orient.ts */
	Oriented: { how: Schema.Literals(ORIENTATIONS) },
	ToggledComponent: {},
	AddedInstance: {},
	/** an instance of a component, from the list of them, on the page or in the frame picked */
	InsertedInstance: { component: Schema.String },
	WentToComponent: {},
	Detached: {},
	/** the component picked has instances: stopping is asked about, and confirmed here */
	ClickedResetPart: { path: Schema.String },
	ClickedResetSlots: { path: Schema.NullOr(Schema.String) },
	ClickedResetInstance: {},
	/** an instance's value for one of its component's props: "" or null gives the default back */
	ChangedPropValue: { prop: Schema.String, value: Schema.NullOr(Schema.String) },
	/** a layer of a component becomes one of its props, of a kind that fits the layer */
	ClickedMakeProp: {
		layer: Schema.String,
		kind: Schema.Literals(["text", "toggle", "swap", "picture"]),
	},
	RenamedProp: { component: Schema.String, prop: Schema.String, name: Schema.String },
	ClickedDeleteProp: { component: Schema.String, prop: Schema.String },
	ClickedMakeDefault: { component: Schema.String, prop: Schema.String, option: Schema.String },
	ClickedAddOption: { component: Schema.String, prop: Schema.String },
	RenamedOption: {
		component: Schema.String,
		prop: Schema.String,
		option: Schema.String,
		name: Schema.String,
	},
	ClickedDeleteOption: { component: Schema.String, prop: Schema.String, option: Schema.String },
	/** the words typed to find a component of the design by its name */
	SearchedComponents: { text: Schema.String },
	/** the prompt that updates the picked component in code, copied for the person's agent */
	ClickedUpdateInCode: {},
	/** every instance of the component on the shown page is picked */
	PickedInstances: { component: Schema.String },
	/** which variant of the picked component the next edits go into; null edits the base */
	PickedVariant: {
		component: Schema.String,
		prop: Schema.String,
		option: Schema.NullOr(Schema.String),
	},
	CombinedVariants: {},
	PushedToComponent: {},
	ConfirmedStopComponent: {},
	CanceledStopComponent: {},
	Worded: { text: Schema.String, words: Schema.String },
	/** font files were picked, to be read, stored and carried */
	PickedFonts: { files: Schema.Array(Schema.instanceOf(globalThis.File)) },
	/** a font was chosen that the design doesn't have: it is brought in, and these texts use it */
	WantedFont: {
		from: FontsFrom,
		texts: Schema.Array(Schema.String),
		/** a font it takes the place of everywhere, once it is here */
		replaces: Schema.optional(Schema.String),
	},
	/** what came of each file, and the texts waiting for the font */
	BroughtFonts: {
		brought: Schema.Array(BroughtFont),
		texts: Schema.Array(Schema.String),
		replaces: Schema.optional(Schema.String),
	},
	/** everything set in one font is to be set in another, given as a stack */
	ReplacedFont: { family: Schema.String, stack: Schema.String },
	/** the layers set in a font are to be picked: those of one page, the one shown when it has any */
	PickedFontLayers: { layers: Schema.Array(Schema.String) },
	RemovedFont: { family: Schema.String },
	/** a picture was picked to fill the selected layer, to be stored first */
	PickedFill: { file: Schema.instanceOf(globalThis.File) },
	/** the picture was stored, or why not */
	StoredFill: {
		layer: Schema.String,
		file: Schema.NullOr(Schema.String),
		reason: Schema.NullOr(Schema.String),
	},
	TogglePicker: { prop: Schema.NullOr(Schema.String) },
	/** a field over a box's sides splits into one for each side, or back */
	ToggledEachSide: { label: Schema.String },
	/** the picked layer is shown as it looks in a state, and styled for it; null, as it is at rest */
	ShowedState: { state: Schema.NullOr(Schema.Literals(STATES)) },
	/** the top frame of the picked layer is shown at a width, and styled for it and up when `from` names it; null, at its own */
	ShowedWidth: { width: Schema.NullOr(Schema.Finite), from: Schema.optional(Schema.String) },
	PickedBorderSide: { side: Schema.Literals(BORDER_SIDES) },
	/** the side's list of versions opened or closed */
	ComparedVersion: {
		pair: Schema.optional(Schema.Struct({ mark: Schema.Int, shown: Schema.Int })),
	},
	ToggledVersions: { open: Schema.Boolean },
	ToggledLabelledOnly: { on: Schema.Boolean },
	/** a label is asked for a version, or no longer */
	LabellingVersion: { version: Schema.optional(Labelling) },
	TypedFind: { text: Schema.String },
	/** ↑ or ↓ on a layer's row: the row above or below is picked, and focus goes with it */
	SteppedRow: { layer: Schema.String, shift: Schema.Boolean },
	/** a key the canvas answers, heard on a layer's row: the caret stays on the rows after it */
	PressedRowKey: {
		key: Schema.String,
		code: Schema.String,
		mod: Schema.Boolean,
		shift: Schema.Boolean,
		alt: Schema.Boolean,
	},
	/** one color of the selection changed to another wherever it is used: shown (live), or kept */
	Recolored: { from: Schema.String, to: Schema.String, live: Schema.Boolean },
	Tinted: { props: Schema.Array(Schema.String), value: Schema.String, live: Schema.Boolean },
	/** the selected shader's settings, shown while something is dragged (live), or kept */
	SetContent: { content: Schema.String, live: Schema.Boolean },
	/** an edit answered: refused or not, and the layers it added, which the canvas read holds now */
	Edited: {
		reason: Schema.NullOr(Schema.String),
		added: Schema.optional(Schema.Array(Schema.String)),
		/** layers someone deleted before it reached the board, which keep it out of sight */
		gone: Schema.optional(Schema.Array(Gone)),
	},
	/** layers deleted under this person's work are brought back, from the toast that says so */
	BroughtBack: { layers: Schema.Array(Schema.String) },
	/** typing in a text paused on these words: they are kept, and it stays open */
	TypingPaused: {
		layer: Schema.String,
		words: Schema.String,
		runs: Schema.optional(Schema.Array(Run)),
	},
	/** ⌘Z and ⌘⇧Z, outside a field: see Steps.ts */
	PressedUndo: {},
	PressedRedo: {},
	/** an undo or a redo answered: the line it went by, if one, and the line it wrote */
	Stepped: {
		by: Schema.Literals(["undo", "redo"]),
		from: Schema.NullOr(Schema.Int),
		reason: Schema.NullOr(Schema.String),
		left: Schema.optional(Schema.Int),
		line: Schema.optional(Schema.Int),
		/** the record the step put back: another than this design's, when ⌘Z reached past it */
		record: Schema.optional(Schema.String),
	},
}

export const DesignPageMessage = UiSchema.TaggedEnum({ ...stageMessages, ...pageMessages })
