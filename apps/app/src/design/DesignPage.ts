import { siteOrigin } from "../SiteOrigin.ts"
import { reworded, Run, RUN_PROPS, sameRuns } from "@kira/board/Runs"
import type { Rich } from "@kira/board/Runs"
import { keptDrawn, placeKept } from "../Drawn.ts"
import { aheadAfter } from "./WordsAhead.ts"
import { AppCommand } from "../AppCommand.ts"
import { mixedAcross } from "./MixedAcross.ts"
import { divided, DrawText, marked, shownAs, typedIn, wordsTypedIn } from "./TextParts.ts"
import type { TextMark } from "./TextMarks.ts"
import { whenHidden } from "../WhenHidden.ts"
import {
	anchors,
	alsoOf,
	textsPicked,
	zoomPivot,
	holderFor,
	NO_FRAME,
	PHONE_LOOKS,
	EMPTY_PASTE,
	pageTakes,
	homeFor,
	AROUND,
	centredOn,
	designTrail,
	linkTarget,
	linkTargets,
	nudged,
	PLAIN_TYPE,
	readCanvas,
	readFile,
	REFUSED,
	SCREEN,
	STARTS,
	storedAs,
	textStylesOf,
	tokensOf,
	PNG_COPIED,
	SAVES,
	saveOf,
	TOOL_KEYS,
	typeOf,
	earlierShown,
	framedOnView,
	onAPhone,
	openedOn,
	Framing,
	comingOf,
	frameName,
	wrapperName,
	withComing,
	areAbout,
} from "./DesignPageRead.ts"
import type { Change } from "./DesignPageRead.ts"
import { CanvasPoint, DesignPageMessage, TabPoint } from "./DesignPageMessages.ts"
import { Panels, PanelsAway, panelsAsked } from "./Panels.ts"
import {
	fitting,
	followedNow,
	Following,
	isBehind,
	ledTo,
	pointsHeard,
	viewSaid,
} from "./Follow.ts"
import {
	saidEnded,
	WORDS_MOST,
	WORDS_STAY,
	WordsField,
	wordsSaid,
	WordsSaying,
} from "./CursorChat.ts"
import type { Kind } from "./DesignPageMessages.ts"
import { styles } from "./DesignPageStyles.ts"
import { placeBetween } from "@kira/board/Body"
import { NOT_A_COLOUR, notAColour } from "@kira/board/ColourText"
import { copiedHtml } from "@kira/board/CopiedWords"
import type { Size } from "@kira/board/Alone"
import { ownerOf } from "@kira/board/Instances"
import { framesOf } from "@kira/board/Looks"
import {
	componentsOf,
	detached,
	drawn,
	inserted,
	instanced,
	keptPart,
	textsOf,
	worded,
} from "./Components.ts"
import { Present, presentKey, stepped } from "./Present.ts"
import { KEEP_PROPORTIONS, proportional } from "./Ratio.ts"
import { ALIGN_KEYS, boldToggled, heardOnRow, keysOf, textKeyOf, textStyled } from "./Keys.ts"
import { CANVAS_OPS, LayerTold } from "@kira/board/Designs"
import type { CanvasOutcome, CanvasVersion } from "@kira/board/Designs"
import { Command, Component, Head, Mount, Subscription } from "effect/ui"
import { codeOf, CODE_COPIED } from "./CopyAs.ts"
import type { Code } from "./CopyAs.ts"
import { keptSize, looseSize } from "./FixedSize.ts"
import { ExportRef, ExportSection } from "./ExportSection.ts"
import {
	asRead,
	baseName,
	ExportSetting,
	ExportSize,
	FIRST_EXPORT,
	Format,
	formatsFor,
	namedApart,
	scaleOf,
} from "./ExportSettings.ts"
import type { ExportFile } from "../kira/DesignExport.ts"
import { CopyText, linkCopied } from "../Clipboard.ts"
import { designHref } from "../routes.ts"
import { ShareMenu } from "../ShareMenu.ts"
import { designLinks, LINK_OF, linkToOf } from "./LinkTo.ts"
import type { LinkTo } from "./LinkTo.ts"
import { CopyHtml } from "./CopyHtml.ts"
import { closeToast, showToast, ToastProvider } from "../ui/uicontext/components/Toast.ts"
import { Html, HtmlCommand, HtmlSubscription } from "effect/ui/html"
import { Effect, Option, Random, Schema, Stream } from "effect"
import { AsyncResult } from "effect/reactivity"
import {
	AddPage,
	Bots,
	Canvas,
	CanvasVersions,
	CopyLayerPng,
	DrawLook,
	ExportLayers,
	formatsMade,
	GetMe,
	meOf,
	PasteCanvas,
	People,
	peopleOf,
	prefixShown,
	Projects,
	projectsOf,
	RestoreCanvas,
	DocGet,
	EditCanvas,
	EditNewLayers,
	RereadCanvas,
	Thread,
	failureText,
	NOTHING_TO_REDO,
	redoToast,
	undoChange,
	undoLastIn,
	undoToast,
} from "../Kira.ts"
import type { UndoSettled } from "../Kira.ts"
import { afterStep, cleared, NO_STEPS, redoStep, Steps, stepsAtRest, undoStep } from "./Steps.ts"
import { AgentEdits } from "./AgentEdits.ts"
import {
	AtWork,
	facing,
	heard,
	inFrames,
	KeepCalmBots,
	readCalmBots,
	RINGED_MS,
	ringed,
	waited,
} from "./AtWork.ts"
import { ConnectAgent } from "./ConnectAgent.ts"
import { QUIET_AFTER_MS } from "@kira/board/AtWork"
import { BotFace } from "../bots/Face.ts"
import {
	isColor,
	isPickingUsed,
	keyOf,
	pickedWithin,
	pickingOf,
	recolorChanges,
	recoloredBy,
	usedColors,
} from "./SelectionColors.ts"
import { copiesIn, Drag, dragging, released, saidOf, shownBy, turnBegan } from "./Drag.ts"
import {
	leaving,
	Mode,
	NEW_PEN,
	penAway,
	armedOf,
	disarmed,
	inHand,
	penOf,
	pointsClosed,
	pointsOf,
	presented,
	presentingOf,
	typed,
	typingOf,
	wordsKept,
	partPicked,
	wordsTyped,
} from "./Mode.ts"
import type { Pen, Points } from "./Mode.ts"
import { closed, openComment, opening, shown, Side, toggled } from "./Side.ts"
import { FileMenu } from "./FileMenu.ts"
import {
	ContextMenu,
	contextMenuClosed,
	ContextMenuState,
} from "../ui/uicontext/components/ContextMenu.ts"
import { choices, chosen } from "./LayerChoice.ts"
import { clips, layoutKind } from "./InspectorLayout.ts"
import { addFlex, keptPlaces, removeFlex, wrapped } from "./Flex.ts"
import {
	Holding,
	carriedInto,
	intoFlow,
	isAbsolute,
	laysOut,
	outOfFlow,
	placeIn,
	Spot,
	movedAlong,
} from "./Flow.ts"
import type { Slot } from "./Flow.ts"
import { layerEntries, layerPicked } from "./LayerMenu.ts"
import { Clipped, ReadClipboard, ReadWords } from "./ReadClipboard.ts"
import { cameWithout, mayHoldLayers, ReadAs, ReadLayers } from "./ReadLayers.ts"
import { OpenTab } from "../OpenTab.ts"
import { after, copiedTo, copiesOf, duplicatesOf, heldIn } from "./Copies.ts"
import { lockedOn } from "./Unlock.ts"
import {
	Began,
	boxAround,
	draggedSize,
	pullsOf,
	resized,
	Sized,
	sizedBy,
	resizedBy,
	sizeSaid,
} from "./Resize.ts"
import type { Found } from "./Resize.ts"
import { canTake, beside, inView, nextFrame, others, within, sweptWith } from "./Walk.ts"
import { KeepDeepPick, readDeepPick } from "./Reach.ts"
import {
	ACCEPTED_PICTURES,
	heldPictures,
	leftBehind,
	missedWords,
	nameElsewhere,
	pictureLayers,
	picturesElsewhere,
	PictureSpot,
	withKept,
} from "./Pictures.ts"
import { BringFonts, FontsFrom } from "../kira/DesignFonts.ts"
import { BringPictures } from "../kira/DesignPictures.ts"
import type { GivenFile } from "../kira/Messages.ts"
import { FileTitle, NAME_SHOWN, Naming, NameStep, stepNaming } from "./FileTitle.ts"
import { allFolded, foldToggled, KeepFolds, openedTo, readFolds } from "./Folds.ts"
import { boardBox, KeepPlace, Places, ReadPlaces, stillOnPage } from "./ViewKept.ts"
import { ComponentList } from "./ComponentList.ts"
import { PageList } from "./PageList.ts"
import { pageAsked, pageBeside, pageCopied, pageEntries, pageMoved, pageOfMenu } from "./Pages.ts"
import { layerOfMenuRow, SIDE_TABS, SidePanel } from "./SidePanel.ts"
import { Theme, ThemeSearchRef, ThemeWordsRef } from "./Theme.ts"
import {
	textStylesPasted,
	themePasted,
	tokenAdded,
	tokenCopied,
	tokenDeleted,
	tokenRenamed,
} from "./ThemeEdits.ts"
import { describedAs, readTheme, themeCss } from "@kira/board/ThemeCss"
import { personColor } from "../PersonColor.ts"
import { TOKEN_NAME } from "@kira/board/Canvas"
import { fontFaces, fromHtml } from "@kira/board/CanvasHtml"
import { fontSources } from "@kira/board/FontFile"
import type { Gesture, Sizing } from "./Layers.ts"
import { PointAt, Presence } from "../PulseLine.ts"
import { Page } from "../ui/uicontext/components/AppFrame.ts"
import { Icon } from "../ui/uicontext/components/whiteboard/icons.ts"
import { chrome } from "../ui/uicontext/components/whiteboard/chrome.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { Kbd } from "../ui/uicontext/components/Kbd.ts"
import { Avatar } from "../ui/uicontext/components/Glyph.ts"
import { Camera, fitBounds, stepZoom, zoomAt } from "../ui/uicontext/components/canvas/Camera.ts"
import { ZoomControl } from "../ui/uicontext/components/canvas/Zoom.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { NoSuchPage } from "../NoSuchPage.ts"
import { NotLoaded } from "../NotLoaded.ts"
import { unread } from "./FileUnread.ts"
import { localeSource } from "../ui/uicontext/components/Locale.ts"
import { sx, visuallyHidden } from "../ui/uicontext/components/Sx.ts"
import { ThreadPanel } from "../ThreadPanel.ts"
import { fontChanges, fontKindOf, fontsOf, fontStack } from "./Fonts.ts"
import { Inspector, shared } from "./Inspector.ts"
import { PanelTop } from "./PanelTop.ts"
import { guidesAfter, guidesOnScreen, Rulers } from "./Rulers.ts"
import { rulerGuidesIn, rulerGuidesText } from "@kira/board/RulerGuides"
import { only } from "../ui/uicontext/components/Emit.ts"
import { pageKeys } from "../ui/uicontext/components/PageKeys.ts"
import { CLOSE_REACH, drawingOf, framedDrawingOf, penShown } from "./Pen.ts"
import { aligned, HELD_BY_FRAME, heldByFrame, spread } from "./Align.ts"
import type { Alignment, Spread } from "./Align.ts"
import { ToolStrip } from "./ToolStrip.ts"
import { CommentBox } from "./CommentBox.ts"
import { boxPlace, commentAt, commentingAt, placeLeft, spotAt } from "./CommentTool.ts"
import {
	besideAll,
	FramePresets,
	heightProp,
	KeepPreset,
	plainFrame,
	presetNamed,
	readPreset,
	sizeWords,
} from "./FramePresets.ts"
import type { FrameSize } from "./FramePresets.ts"
import { covering, cropChanges, cropOf, cutShown, recropped, scaledWith } from "./Crop.ts"
import { copiedHere, instead, onTop } from "./PasteOn.ts"
import type { PasteWay } from "./PasteOn.ts"
import { FAR_NUDGE, KeepFarNudge, NudgeSettings, readFarNudge } from "./Nudge.ts"
import { guidedFrame, GuideOverlay } from "./GuideOverlay.ts"
import { halved, kept, KeepPixels, PixelChoice, PixelGrid, readPixelsOff } from "./Pixels.ts"
import { askedBy, KeepNumberZoom, lookedOn, readNumberZoom } from "./NumberZoom.ts"
import { lookSwapped, refitted, standing, viewBoxOf, withStrokeWidth } from "./Drawing.ts"
import { pulled, reachOf, squared, turnedPoint } from "./PathHandles.ts"
import { drawnPoints, endUnder } from "./PenOn.ts"
import { inDrawing, pathIn, pointsShown, reshaped, withoutPoint, withPoint } from "./PathEdit.ts"
import { pictured, readFills, writeFills } from "./Fills.ts"
import { GradientHandles } from "./GradientHandles.ts"
import { constrained, constraintOf, shifted } from "./Constraints.ts"
import { spacedTo, zonesOf } from "./Spacing.ts"
import { SpacingHandles } from "./SpacingHandles.ts"
import { BORDER_SIDES } from "./InspectorBorder.ts"
import { oriented } from "./Orient.ts"
import { coloredBy, PickScreenColor } from "./ScreenColor.ts"
import { along, framed, TURN_REACH, turned, turnOf } from "./Turn.ts"
import { arranged, loneFrame, CanvasRef, FIRST_VIEW, Stage } from "./Stage.ts"
import { Box, GuideLine, Lie } from "./StageTypes.ts"
import { pinched, scrolled } from "./StageReads.ts"
import { sidesOf, withUnit } from "./Units.ts"
import type { Layer } from "./StageTypes.ts"
import {
	allBeside,
	byPlace,
	pageShown,
	colorsIn,
	droppedTogether,
	engineCanvas,
	framesFor,
	labelOf,
	aloneHtml,
	nextToken,
	pageOf,
	pickedHtml,
	sizedAs,
	unfilled,
	writtenBy,
	gesturedBy,
	topOf,
	ungrouped,
	widened,
	stays,
} from "./Layers.ts"

/**
 * A sheet over the canvas ended (the pen's, a path's points): the caret it had goes back to the
 * canvas, whose keys (Enter, Backspace, the arrows) are heard only while it has it.
 */
/** How long the stacking hint is on screen when nothing puts it away sooner. */
const HINT_STAYS = "6 seconds"

/** The stacking hint after the next press: no longer said, and remembered as said. */
const hintRested = (stacking: "saying" | "said" | undefined) =>
	stacking === undefined ? {} : { stacking: "said" as const }

/** Half of what a new frame is drawn as, to put its middle where the person looks. */
const AROUND_HALF = { x: 80, y: 80 }
/** The room a frame made around a shape keeps about it, and half of a shape's starting size. */
const AROUND_ROOM = 16
const SHAPE_HALF = { x: 60, y: 60 }
/** How wide a press on the text tool must be dragged (on the screen) to be a box of its own, not a click. */
const TEXT_DRAG_LEAST = 24
const SCREEN_HALF = { x: 195, y: 422 }

/** The picture tool's file input, for ⇧⌘K to open. */
const PictureInput = Html.ref("DesignPage.picture", "input")

const backToCanvas = () => HtmlCommand.focus(CanvasRef, () => Component.noop)

/**
 * Picks the random part of the ids this page makes for the layers it adds, once as it starts:
 * two pages on one design then never make the same id. A server runs no Command, so the
 * browser picks it; Back, forward and a reload pick it again.
 */
const PickMint = AppCommand.make("DesignPage.PickMint", {}, () =>
	Random.nextIntBetween(0, 36 ** 8).pipe(
		Effect.map((n) => DesignPageMessage.PickedMint({ mint: n.toString(36) })),
	),
)

const ReadDeep = AppCommand.make("DesignPage.ReadDeepPick", {}, () =>
	Effect.map(readDeepPick, (on) => DesignPageMessage.ReadDeepPick({ on })),
)

const ReadCalm = AppCommand.make("DesignPage.ReadCalmBots", {}, () =>
	Effect.map(readCalmBots, (on) => DesignPageMessage.ReadCalmBots({ on })),
)

/** One list, so a design with none folded is seen not to change. */
const NONE_FOLDED: ReadonlyArray<string> = []

const ReadFolded = AppCommand.make(
	"DesignPage.ReadFolds",
	{ args: { design: Schema.String } },
	({ design }) =>
		Effect.map(readFolds(design), (folded) => DesignPageMessage.ReadFolds({ folded })),
)

const ReadPreset = AppCommand.make("DesignPage.ReadPreset", {}, () =>
	Effect.map(readPreset, (name) => DesignPageMessage.ReadPreset({ name })),
)
const ReadDigits = AppCommand.make("DesignPage.ReadNumberZoom", {}, () =>
	Effect.map(readNumberZoom, (on) => DesignPageMessage.ReadNumberZoom({ on })),
)

const ReadPixels = AppCommand.make("DesignPage.ReadPixels", {}, () =>
	Effect.map(readPixelsOff, (off) => DesignPageMessage.ReadPixels({ off })),
)

const ReadNudge = AppCommand.make("DesignPage.ReadFarNudge", {}, () =>
	Effect.map(readFarNudge, (px) => DesignPageMessage.ReadFarNudge({ px })),
)

const ReadFormats = AppCommand.make("DesignPage.ReadFormats", {}, () =>
	Effect.map(formatsMade, (made) => DesignPageMessage.ReadFormats({ made })),
)

/** The File menu's choices of how a press picks and how bots are shown, beside the ways to save. */
const DEEP_PICK = "deep-pick"
const CALM_BOTS = "calm-bots"
const NUMBER_ZOOM = "number-zoom"
const PIXEL_GRID = "pixel-grid"
const PIXEL_SNAP = "pixel-snap"
const NUDGE = "nudge-settings"
const LAYOUT_GUIDES = "layout-guides"
const RULERS = "rulers"
const POINTERS = "pointers"
const PINS = "pins"

/** What a phone's File menu keeps: where a file is saved from, and the bots' motion. The rest is for keys and a pointer. */
const PHONE_FILE_ROWS: ReadonlySet<string> = new Set([
	...SAVES.map(({ value }) => value),
	CALM_BOTS,
])

/** Why something on the clipboard takes no layer's place. */
const ONLY_COPIED_HERE = "Only layers copied in this design can replace the ones you picked."

/** The save a menu's pick asks for, if it names one. */
const exportOf = (value: string) => {
	if (value === DEEP_PICK) {
		return DesignPageMessage.ToggledDeepPick()
	}
	if (value === NUMBER_ZOOM) {
		return DesignPageMessage.ToggledNumberZoom()
	}
	if (value === PIXEL_GRID || value === PIXEL_SNAP) {
		return DesignPageMessage.ToggledPixels({ choice: value === PIXEL_GRID ? "grid" : "snap" })
	}
	if (value === "hidden" || value === "minimal") {
		return DesignPageMessage.AskedPanels({ panels: value })
	}
	if (value === NUDGE) {
		return DesignPageMessage.ShownNudge({ open: true })
	}
	if (value === LAYOUT_GUIDES) {
		return DesignPageMessage.ToggledGuides()
	}
	if (value === RULERS) {
		return DesignPageMessage.ToggledRulers()
	}
	if (value === POINTERS) {
		return DesignPageMessage.ToggledPointers()
	}
	if (value === PINS) {
		return DesignPageMessage.ToggledPins()
	}
	if (value === CALM_BOTS) {
		return DesignPageMessage.ToggledCalmBots()
	}
	const save = saveOf(value)
	return save === undefined
		? undefined
		: DesignPageMessage.ClickedExport({ as: save.as, scale: save.scale })
}

/**
 * How long typing in a text pauses before the words it holds are kept, as they are when it is
 * closed: a page left with the caret still in it (a link, Back, a reload) says nothing as it
 * goes, and loses only what was typed in this last moment.
 */
const KEEP_TYPED_AFTER = "600 millis"

/** Once typing in `layer` pauses on `words`: started over by each key, as the words change. */
const typingPaused = (layer: string, words: string, runs?: Rich["runs"]) =>
	Subscription.make("typing-paused", `${layer}:${JSON.stringify(runs ?? [])}:${words}`, () =>
		Stream.fromEffect(Effect.sleep(KEEP_TYPED_AFTER)).pipe(
			Stream.map(() => DesignPageMessage.TypingPaused({ layer, words, runs })),
		),
	)

/**
 * A size or a color that was dragged, or a text's words typed on the canvas, is drawn, until the
 * board's answer is read, for as long as the layer still holds what it held before. An undo or a
 * redo is what makes a layer hold that again, so a step asked for draws none of them: the canvas
 * is the board's from there. So too the layers on their way (`coming`): after a step, a refusal
 * or a reload, the next add goes by the canvas read.
 */
/** The toast that says a font is on its way, and how long one may take before it is let go. */
const FONTS_COMING = "fonts:coming"
const FONTS_WAIT = 60_000

const NOT_DRAGGED = {
	resizing: null,
	tint: null,
	recolor: null,
	written: null,
	coming: [],
} as const

/**
 * How long an add's answer waits for the canvas to be read again with what it added: until then
 * the layers it added are on their way, and the next add counts them and goes into them.
 */
const READ_BACK = "5 seconds"
const TOO_MANY = "That is too many layers to change at once."

/** Said of a layer put down before the design is read: there is no page to put it on yet. */
const NOT_OPEN_YET = "This design is still opening. Try again in a moment."

/** Whether a text was just added to be written in, and the board has not made it yet. */
const waitingText = (mode: Mode, layers: ReadonlyArray<{ readonly id: string }>) =>
	mode._tag === "Typing" && !layers.some((each) => each.id === mode.layer)

// an undo's or a redo's answer, as the page hears it
const steppedBy = (
	by: "undo" | "redo",
	from: number | null,
	{ reason, left, line, record }: typeof UndoSettled.Type,
) =>
	DesignPageMessage.Stepped({
		by,
		from,
		reason,
		...(left === undefined ? {} : { left }),
		...(line === undefined ? {} : { line }),
		...(record === undefined ? {} : { record }),
	})

/**
 * What a step says, if anything. One that put back all it took on this design says nothing: the
 * canvas shows it. One refused and one that left parts as others made them say so, and so does an
 * undo that reached outside this design, as a server from before the board kept it here may do.
 */
export const stepToast = (
	design: string,
	{
		by,
		reason,
		left,
		record,
	}: {
		readonly by: "undo" | "redo"
		readonly reason: string | null
		readonly left?: number | undefined
		readonly record?: string | undefined
	},
) => {
	const toast = (by === "undo" ? undoToast : redoToast)(reason, left, "part")
	if (reason !== null || (left ?? 0) > 0) {
		return Option.some(toast)
	}
	return record === undefined || record === design
		? Option.none()
		: Option.some({ ...toast, description: "It was a change outside this design." })
}

// A design file's page: its pages and layers at the left, the canvas, and the selected
// layer's styles at the right. Every change is sent to the board as ops; the canvas shown is
// what the board answers.

/** What was sized, as the board keeps it: only what differs from what each layer held. */
const changesOf = (sized: ReadonlyArray<Sized>) =>
	sized.flatMap(({ layer, styles, was }) =>
		Object.entries(styles).flatMap(([prop, value]) =>
			value === was[prop] ? [] : [{ _tag: "SetStyle" as const, layer, prop, value }],
		),
	)

/** Where the pen's next point goes: where it is pressed, or with shift at an eighth of a turn. */
const penTo = (pen: Pen, at: { readonly x: number; readonly y: number }, shift: boolean) => {
	const last = pen.points.at(-1)
	if (last === undefined || !shift) {
		return at
	}
	const by = squared({ x: at.x - last.x, y: at.y - last.y })
	return { x: last.x + by.x, y: last.y + by.y }
}

const DesignPageMade = Html.component({
	name: "DesignPage",
	reads: { locale: localeSource },
	props: Schema.Struct({
		id: Schema.String,
		/** a link's page and layer: shown and picked as the file opens */
		page: Schema.optional(Schema.NullOr(Schema.String)),
		layer: Schema.optional(Schema.NullOr(Schema.String)),
	}),
	model: Schema.Struct({
		/** the page shown; null until one is picked: the first */
		page: Schema.NullOr(Schema.String),
		selected: Schema.NullOr(Schema.String),
		/** the other layers picked with shift, while `with` is the one selected */
		also: Schema.Struct({
			with: Schema.NullOr(Schema.String),
			layers: Schema.Array(Schema.String),
		}),
		/** what the canvas is being used for: typing, the pen, a drawing's points, presenting */
		mode: Mode,
		/** the color property of the selected layer whose picker is open */
		picking: Schema.NullOr(Schema.String),
		/** the inspector's fields over a box's sides shown as a field for each side, by label */
		eachSide: Schema.optional(Schema.Array(Schema.String)),
		/** the side a layer's border is being changed on; every other layer is at all of them */
		borderSide: Schema.optional(
			Schema.Struct({ layer: Schema.String, side: Schema.Literals(BORDER_SIDES) }),
		),
		/** whether the side's list of versions is open */
		versionsOpen: Schema.optional(Schema.Boolean),
		// the words typed to find a layer by its name
		find: Schema.optional(Schema.String),
		/** what is shown beside the canvas: the pages and layers, until the theme is asked for */
		sideTab: Schema.optional(Schema.Literals(SIDE_TABS)),
		/** the names given to tokens and text styles here, which the canvas may not have answered with yet */
		given: Schema.optional(Schema.Array(Schema.String)),
		/** what is looked for in the theme */
		themeQuery: Schema.optional(Schema.String),
		/** the token whose description is being written, though it has none yet */
		describing: Schema.optional(Schema.NullOr(Schema.String)),
		/** the row ↑ or ↓ last went to in the layers list: focus is on it */
		stepped: Schema.optional(Schema.NullOr(Schema.String)),
		/**
		 * A color being dragged in the picker: shown on the canvas without being kept, for as
		 * long as the layer still holds `was`. The release keeps it as one change.
		 */
		tint: Schema.NullOr(
			Schema.Struct({
				layer: Schema.String,
				props: Schema.Array(Schema.String),
				value: Schema.String,
				was: Schema.String,
			}),
		),
		/** a color of the selection being changed to another: shown everywhere it is used until kept */
		recolor: Schema.optional(
			Schema.NullOr(Schema.Struct({ from: Schema.String, to: Schema.String })),
		),
		/** where the selected layer is drawn on the stage, as the stage measured it */
		box: Schema.NullOr(Box),
		/** how it lies in that box: its own size before any turn, and its turn in all */
		lie: Schema.NullOr(Lie),
		/** what the selected layer is drawn with, for the properties the inspector shows */
		computed: Schema.Record(Schema.String, Schema.String),
		/** where the layers picked beside the selected one are drawn, in the stage's pixels */
		alsoBoxes: Schema.Array(Schema.Struct({ layer: Schema.String, box: Box })),
		/** where each layer picked is in the frame that holds it, for it to leave the flow or join it */
		spots: Schema.Array(Spot),
		/** where what the selected frame holds is in it, for it to start or stop laying it out */
		within: Schema.optional(Schema.NullOr(Holding)),
		/** where the page's only frame is drawn while nothing is picked: what saving the page is sized by */
		loneBox: Schema.optional(Schema.NullOr(Box)),
		/** where the frame whose layout guides are shown is drawn */
		guidedBox: Schema.optional(Schema.NullOr(Box)),
		/** the layout guides are hidden: not drawn, and not met by what is carried */
		guidesHidden: Schema.optional(Schema.Boolean),
		/** whether the rulers are drawn along the stage's top and left edges */
		rulers: Schema.optional(Schema.Boolean),
		/** the guide being dragged: where it stood (none for a new one), and where it is now (none over a ruler) */
		guiding: Schema.optional(
			Schema.NullOr(
				Schema.Struct({
					axis: Schema.Literals(["x", "y"]),
					was: Schema.NullOr(Schema.Finite),
					at: Schema.NullOr(Schema.Finite),
				}),
			),
		),
		/**
		 * What is being sized by a handle, or was last: how each layer was when it began, and what
		 * each is drawn with without being kept, for as long as it still holds what it held then.
		 */
		resizing: Schema.optional(
			Schema.NullOr(Schema.Struct({ began: Schema.Array(Began), sized: Schema.Array(Sized) })),
		),
		/**
		 * A text's words typed on the canvas and kept, closed or paused on: drawn without waiting for
		 * the board, for as long as the layer still holds `was`.
		 */
		written: Schema.optional(
			Schema.NullOr(
				Schema.Struct({
					layer: Schema.String,
					content: Schema.String,
					runs: Schema.optional(Schema.Array(Run)),
					was: Schema.String,
					wasRuns: Schema.optional(Schema.Array(Run)),
				}),
			),
		),
		camera: Camera,
		/** where this person last looked on each page, as this browser kept it: unset until it has been read */
		places: Schema.optional(Places),
		/** the camera the page was brought in to, or where it was put back: not a place of its person's */
		fitted: Schema.optional(Camera),
		/** who has this design open, this person among them */
		here: Schema.Array(Schema.String),
		/** what is beside the canvas: the inspector, or the comments and the one open */
		side: Side,
		/** where the layers with open comments were last measured on the stage */
		pins: Schema.Array(Schema.Struct({ layer: Schema.String, x: Schema.Finite, y: Schema.Finite })),
		/** a layer's styles, copied to be put on others */
		copiedStyles: Schema.NullOr(Schema.Record(Schema.String, Schema.String)),
		/** the words being typed in the inspector for a text, kept until they are written */
		typing: Schema.optional(
			Schema.NullOr(Schema.Struct({ layer: Schema.String, words: Schema.String })),
		),
		/** the layer whose row is open to rename it */
		renaming: Schema.NullOr(Schema.String),
		/** the frames folded in the list of layers; none when left out */
		folded: Schema.optional(Schema.Array(Schema.String)),
		/** the page whose name is being typed over in the list of pages */
		renamingPage: Schema.optional(Schema.NullOr(Schema.String)),
		/** the design's name in the header: shown, or being typed in its place */
		naming: Schema.optional(Naming),
		/** whether the view still owes what is drawn a framing */
		framing: Framing,
		/** how large the stage is and where everything drawn is, as the stage measured it */
		view: Schema.NullOr(
			Schema.Struct({
				width: Schema.Finite,
				height: Schema.Finite,
				all: Schema.NullOr(Box),
				/** the page's first frame: what a phone opens on */
				first: Schema.optional(Schema.NullOr(Box)),
			}),
		),
		/** where a layer being dragged would go, as the stage marked it */
		drop: Schema.NullOr(Box),
		/** where each of the others' tabs points on this design */
		points: Schema.Array(TabPoint),
		/** where this page last said it points on the canvas, to say it again with a gesture */
		aim: Schema.NullOr(Schema.Struct({ x: Schema.Finite, y: Schema.Finite })),
		/** the frame the pointer is over on the canvas, where a layer added by its tool goes */
		over: Schema.optional(Schema.NullOr(Schema.String)),
		/** how many layers this page has made in a frame of their own, to name each anew */
		made: Schema.optional(Schema.Finite),
		/**
		 * The random part of every id this page makes, so no other page makes the same: see
		 * `PickMint`. Until it is picked, and in a page an older build saved, the canvas's seq
		 * stands in for it.
		 */
		mint: Schema.optional(Schema.String),
		/**
		 * The layers this page asked the board to add whose answer it has not heard: the next add
		 * goes by them as by the canvas read, so a frame added and a text added at once go
		 * together. Each leaves with its add's answer, heard once the canvas is read again; all
		 * leave on a refusal, an undo or a redo, a version brought back, and a reload.
		 */
		coming: Schema.optional(Schema.Array(LayerTold)),
		/** what this page is dragging on the canvas, and what the others are told of it */
		drag: Drag,
		/** the layer pointed at, on the canvas or in the list */
		hovered: Schema.optional(Schema.NullOr(Schema.String)),
		/** the frame a key went to, to be brought into view once it is measured where it is drawn */
		seeking: Schema.optional(Schema.NullOr(Schema.String)),
		/** the layers listed to pick one from, and the list's own state: see LayerChoice.ts */
		choice: Schema.optional(
			Schema.Struct({ menu: ContextMenuState, under: Schema.Array(Schema.String) }),
		),
		/** whether a press picks the deepest layer, always: see Reach.ts */
		deep: Schema.optional(Schema.Boolean),
		/** the bots at work here now: see AtWork.ts */
		atWork: Schema.optional(Schema.Array(AtWork)),
		/** whether they are shown without motion, as this person chose */
		calm: Schema.optional(Schema.Boolean),
		/** the comments' pins are put out of the way, as this person asked: shown when left out */
		pinsHidden: Schema.optional(Schema.Boolean),
		/** the others' pointers are put out of the way, as this person asked: shown when left out */
		pointersHidden: Schema.optional(Schema.Boolean),
		/** what stands around the canvas: all of it when left out */
		panels: Schema.optional(Panels),
		/** whom this page follows, and where they led it: see Follow.ts */
		following: Schema.optional(Schema.NullOr(Following)),
		/** a digit alone zooms and does not set opacity, as this person chose */
		digits: Schema.optional(Schema.Boolean),
		/** how far an arrow with shift goes, once read, and whether that is being set */
		farNudge: Schema.optional(Schema.Finite),
		nudging: Schema.optional(Schema.Boolean),
		/** of the pixel grid and snapping to pixels, those this person turned off */
		pixelsOff: Schema.optional(Schema.Array(PixelChoice)),
		/** the size a click with the frame tool makes: the one last picked in this browser */
		preset: Schema.optional(Schema.String),
		/** how each layer is saved, for those changed from the first: kept while the page is open */
		exports: Schema.optional(Schema.Record(Schema.String, Schema.Array(ExportSetting))),
		/** the formats this browser writes beside those all do; none until it has said */
		formats: Schema.optional(Schema.Array(Format)),
		/** the box being drawn on the empty canvas to pick frames, in the stage's pixels */
		marquee: Schema.NullOr(Box),
		/** where the layer being carried snapped, in the stage's pixels */
		guides: Schema.Array(GuideLine),
		/** the distances shown while alt is held over a layer, in the stage's pixels */
		measures: Schema.Array(Schema.Struct({ ...GuideLine.fields, label: Schema.String })),
		error: Schema.NullOr(Schema.String),
		/** how many typed colors were turned away: the color fields are made anew by each */
		refusals: Schema.optional(Schema.Finite),
		/**
		 * How a stacking frame places its layers, said on the canvas: being said until the next
		 * press, or said already on this visit. Absent until it is first said. A layer added says
		 * it once a visit; one carried that stays where it was says it every time
		 */
		stacking: Schema.optional(Schema.Literals(["saying", "said"])),
		/** the lines ⌘Z and ⌘⇧Z go by on this visit: see Steps.ts */
		steps: Steps,
		/**
		 * The last step that said nothing on the screen, for a screen reader: the canvas showed it,
		 * which someone not looking at the canvas does not see. Its count makes each one new.
		 */
		said: Schema.Struct({ words: Schema.String, count: Schema.Int }),
		/**
		 * What was typed while a text just added waited for the board to make it: no key acts on
		 * the canvas meanwhile, and the text takes the words itself as it opens. See WordsAhead.ts.
		 */
		held: Schema.String,
		/** how many clicks and double clicks for a text came to none: the stage gives the keys back */
		refused: Schema.optional(Schema.Int),
	}),
	message: DesignPageMessage,
	// Back, forward and a reload start no call again and hold no pointer: nothing is dragged,
	// no undo is on its way, and who is here is heard afresh
	restore: (model) => ({
		...model,
		...NOT_DRAGGED,
		// a text typed in opens again with the board's words, and owes none kept
		mode:
			model.mode._tag === "Typing"
				? Mode.Typing({ layer: model.mode.layer })
				: saidEnded(model.mode),
		following: null,
		// the name is shown, not a field without the caret
		naming: NAME_SHOWN,
		drag: Drag.None(),
		marquee: null,
		hovered: null,
		choice: undefined,
		seeking: null,
		guides: [],
		measures: [],
		here: [],
		points: [],
		aim: null,
		steps: stepsAtRest(model.steps),
	}),
	queries: {
		file: { query: DocGet, args: ({ props }) => ({ id: props.id }) },
		projects: { query: Projects, args: () => ({}) },
		canvas: { query: Canvas, args: ({ props }) => ({ id: props.id }) },
		versions: { query: CanvasVersions, args: ({ props }) => ({ id: props.id }) },
		me: { query: GetMe, args: () => ({}) },
		people: { query: People, args: () => ({}) },
		bots: { query: Bots, args: () => ({}) },
		thread: { query: Thread, args: ({ props }) => ({ homeType: "doc" as const, home: props.id }) },
	},
}).make({
	// this page is on the design for as long as it shows it, and hears who else is
	subscriptions: ($) => [
		// the tools by their letters, as the page's keys: a field typed in keeps them
		pageKeys([
			...TOOL_KEYS.map(({ key, kind }) => ({
				key,
				message: DesignPageMessage.PressedTool({ kind }),
			})),
			// the other letter people know a frame by
			{ key: "a", message: DesignPageMessage.PressedTool({ kind: "frame" }) },
			{ key: "p", message: DesignPageMessage.ToggledPen() },
			{ key: "i", message: DesignPageMessage.PressedEyedropper() },
			{ key: "v", message: DesignPageMessage.PickedSelect() },
			{ key: "h", message: DesignPageMessage.ToggledPan() },
			{ key: "c", shift: false, message: DesignPageMessage.ToggledComment() },
			{ key: "/", message: DesignPageMessage.PressedSay() },
			// from the button pressed to follow them too, where the canvas does not hear it
			...($.model.following === undefined || $.model.following === null
				? []
				: [{ key: "Escape", message: DesignPageMessage.StoppedFollowing() }]),
			// the canvas answers it itself while the focus is there, and cancels it
			...(inHand($.model.mode)
				? [{ key: "Escape", message: DesignPageMessage.PutToolAway() }]
				: []),
			// the page's own undo and redo, in place of the workspace's undo key: a field keeps them
			// rows match in order and a row without shift takes it too: redo's goes first
			{ key: "z", mod: true, shift: true, message: DesignPageMessage.PressedRedo() },
			{ key: "z", mod: true, message: DesignPageMessage.PressedUndo() },
		]),
		// keys the frame around the page has too, taken before it hears them: ⇧⌘K, which Search
		// would open on, and with a text picked ⌘B; with none picked ⌘B is the sidebar's
		HtmlSubscription.shortcuts(
			[
				...["k", "K"].map((key) => ({
					key,
					mod: true,
					shift: true,
					message: DesignPageMessage.PressedPlacePicture(),
				})),
				// the frame's side panel is none of a design's: here its key is for these
				{
					key: ".",
					mod: true,
					shift: false,
					whileTyping: true,
					message: DesignPageMessage.AskedPanels({ panels: "hidden" }),
				},
				// Shift makes it | on most layouts
				...["\\", "|"].map((key) => ({
					key,
					mod: true,
					shift: true,
					whileTyping: true,
					message: DesignPageMessage.AskedPanels({ panels: "minimal" }),
				})),
				// the side's two tabs, from anywhere but the canvas, which hears them by where the
				// keys are: Option makes other characters of 1 and 2 on a Mac
				...(
					[
						["1", "design"],
						["¡", "design"],
						["2", "theme"],
						["™", "theme"],
					] as const
				).map(([key, tab]) => ({
					key,
					alt: true,
					shift: false,
					message: DesignPageMessage.PickedSideTab({ tab }),
				})),
				// in place of the browser's own search, which would find the page's words
				...($.model.sideTab === "theme"
					? [
							{
								key: "f",
								mod: true,
								shift: false,
								whileTyping: true,
								message: DesignPageMessage.PressedFindTheme(),
							},
						]
					: []),
				...(textsPicked($.model, readCanvas($.queries)?.layers ?? []).length > 0
					? ["b", "B"].map((key) => ({
							key,
							mod: true,
							shift: false,
							message: DesignPageMessage.PressedBold(),
						}))
					: []),
			],
			{ capture: true },
		),
		$.model.mode._tag === "Typing" &&
			$.model.mode.words !== undefined &&
			typingPaused($.model.mode.layer, $.model.mode.words, $.model.mode.runs),
		// SEEN: the stacking hint stayed for good, over the foot of a low frame. Said, it goes
		$.model.stacking === "saying" &&
			Subscription.make("stacking-said", $.model.selected ?? "", () =>
				Stream.fromEffect(Effect.sleep(HINT_STAYS)).pipe(
					Stream.map(() => DesignPageMessage.HintSaid()),
				),
			),
		// and at once when the page hides, which may be the last the page knows of: as a pause keeps them
		$.model.mode._tag === "Typing" &&
			$.model.mode.words !== undefined &&
			whenHidden(
				DesignPageMessage.TypingPaused({
					layer: $.model.mode.layer,
					words: $.model.mode.words,
					runs: $.model.mode.runs,
				}),
			),
		// what this page shows is told as it moves, for whoever follows; alone, there is no one to tell
		$.model.here.length > 1 &&
			$.model.view !== null &&
			Subscription.make(
				"view-said",
				[
					// the page shown, not the one asked for: one just added is shown once it is read
					pageShown(readCanvas($.queries)?.pages ?? [], $.model.page)?.id,
					$.model.camera.x,
					$.model.camera.y,
					$.model.camera.zoom,
					$.model.view.width,
					$.model.view.height,
					$.model.following?.person,
					...$.model.here,
				].join(" "),
				() => Stream.succeed(DesignPageMessage.ViewMoved()),
			),
		isBehind($.model, readCanvas($.queries)?.pages ?? []) &&
			Subscription.make("leader-page", $.props.id, () =>
				Stream.succeed(DesignPageMessage.LeaderPageRead()),
			),
		// words said at the pointer go once their typing has stopped for so long
		$.model.mode._tag === "Saying" &&
			Subscription.make("words-fade", $.model.mode.words, () =>
				Stream.fromEffect(Effect.sleep(WORDS_STAY)).pipe(
					Stream.map(() => DesignPageMessage.EndedWords({ by: "time" })),
				),
			),
		Subscription.make("points", $.props.id, () =>
			Stream.unwrap(
				Effect.map(Effect.service(Presence), (presence) => presence.points($.props.id)),
			).pipe(Stream.map((point) => DesignPageMessage.PointedBy(point))),
		),
		Subscription.make("here", $.props.id, () =>
			Stream.unwrap(
				Effect.map(Effect.service(Presence), (presence) => presence.on($.props.id)),
			).pipe(Stream.map((people) => DesignPageMessage.Here({ people }))),
		),
		// read the canvas again at once when someone else changes it, not at the pulse's pace
		Subscription.make("nudged", $.props.id, () =>
			Stream.unwrap(
				Effect.map(Effect.service(Presence), (presence) => presence.nudges($.props.id)),
			).pipe(Stream.map(() => DesignPageMessage.Nudged())),
		),
		Subscription.make("works", $.props.id, () =>
			Stream.unwrap(
				Effect.map(Effect.service(Presence), (presence) => presence.works($.props.id)),
			).pipe(
				Stream.map(({ bot, name, mark, layers, done }) =>
					DesignPageMessage.BotWorked({ bot, name, mark, layers, done }),
				),
			),
		),
		// each change begins its two waits anew: what it ringed, and how long the bot counts as here
		...($.model.atWork ?? []).map(({ bot, count }) =>
			Subscription.make("bot-waits", `${bot}:${count}`, () =>
				Stream.concat(
					Stream.fromEffect(Effect.sleep(RINGED_MS)).pipe(
						Stream.map(() => DesignPageMessage.BotWaited({ bot, count, quiet: false })),
					),
					Stream.fromEffect(Effect.sleep(QUIET_AFTER_MS - RINGED_MS)).pipe(
						Stream.map(() => DesignPageMessage.BotWaited({ bot, count, quiet: true })),
					),
				),
			),
		),
		Subscription.make("looks", $.props.id, () =>
			Stream.unwrap(
				Effect.map(Effect.service(Presence), (presence) => presence.looks($.props.id)),
			).pipe(Stream.map((look) => DesignPageMessage.AskedLook({ look }))),
		),
	],
	init: ($) =>
		$.set({
			said: { words: "", count: 0 },
			held: "",
			page: $.props.page ?? null,
			selected: $.props.layer ?? null,
			// a link's layer is brought into view once it is measured
			seeking: $.props.layer ?? null,
			also: { with: null, layers: [] },
			mode: Mode.Idle(),
			picking: null,
			tint: null,
			recolor: null,
			box: null,
			lie: null,
			computed: {},
			alsoBoxes: [],
			spots: [],
			resizing: null,
			here: [],
			pins: [],
			renaming: null,
			copiedStyles: null,
			side: Side.Inspector(),
			view: null,
			drop: null,
			points: [],
			aim: null,
			drag: Drag.None(),
			marquee: null,
			guides: [],
			measures: [],
			camera: FIRST_VIEW,
			framing: "waiting",
			error: null,
			steps: NO_STEPS,
		}).run(
			PickMint.make(),
			ReadDeep.make(),
			ReadCalm.make(),
			ReadPreset.make(),
			ReadPixels.make(),
			ReadNudge.make(),
			ReadDigits.make(),
			ReadFolded.make({ design: $.props.id }),
			ReadFormats.make(),
		),
	update: ($, message) => {
		const canvas = readCanvas($.queries)
		// what names the next layer this page makes: its random part, and one more than it has made
		const made = ($.model.made ?? 0) + 1
		const minted = `${$.model.mint ?? canvas?.seq ?? 0}-${made}`
		const layers = canvas?.layers ?? []
		const selected = layers.find((layer) => layer.id === $.model.selected)
		const parentOf = (layer: Layer | undefined) => layers.find((each) => each.id === layer?.parent)
		/**
		 * Tells the others where this page points, what it is dragging a layer to, what it shows and
		 * what is said at the pointer. Off the stage, dragging and saying nothing, it points nowhere.
		 * What is too long for the room goes unsaid; the point still goes. A view someone else leads
		 * is not told: two who follow each other would lead each other on without end.
		 */
		const tell = (
			gesture: Gesture | null,
			aim: { readonly x: number; readonly y: number } | null,
			words: string | null = wordsSaid($.model.mode),
		) => {
			const page = shownPage()
			const view =
				$.model.here.length > 1 && follows() === null
					? viewSaid($.model.camera, $.model.view)
					: undefined
			const away = aim === null && gesture === null
			// words said with the pointer off the stage are said in its middle, as they are typed there
			const middle = aim === null && words !== null ? middleShown() : null
			const at = aim ?? middle
			const point =
				page === undefined || (away && view === undefined && words === null)
					? null
					: {
							page: page.id,
							x: at === null ? null : Math.round(at.x),
							y: at === null ? null : Math.round(at.y),
							layer: away && words === null ? null : $.model.selected,
							gesture,
							...(view === undefined ? {} : { view }),
							...(words === null ? {} : { words }),
						}
			return PointAt.make({
				id: $.props.id,
				at: point === null ? null : fitting(point),
			}).pipe(Command.as(DesignPageMessage.Pointed()))
		}
		/** Who leads this page's view now, if anyone. */
		const follows = () =>
			followedNow($.model.following, {
				page: shownPage()?.id ?? null,
				camera: $.model.camera,
			})
		/** The view put where this person leads it, as their page last said; null when no one leads. */
		const led = (person: string | null, points: ReadonlyArray<typeof TabPoint.Type>) => {
			if (person === null) {
				return { following: null }
			}
			const here = { page: shownPage()?.id ?? null, camera: $.model.camera }
			const to = ledTo(points, person, $.model.view)
			// a page of theirs this one has not read yet is gone to once it is
			return to === undefined || !(canvas?.pages ?? []).some((each) => each.id === to.page)
				? { following: { person, ...here } }
				: {
						following: { person, ...to },
						camera: to.camera,
						page: to.page,
						...(to.page === here.page ? {} : { selected: null }),
					}
		}
		/** Tells the others a gesture ended, when one was told: the layer goes back to what it holds. */
		const untold = () => (saidOf($.model.drag) === null ? [] : [tell(null, $.model.aim)])
		/** a frame, a text or a rectangle: into the selected frame, or beside the selected layer */
		// a text just added is open to be written in: its words are picked, so the first key
		// typed takes their place, and the tools' letters are words there
		const writing = (kind: string, layer: string) =>
			kind === "text" && leaving($.model.mode) !== "keep-path"
				? { mode: Mode.Typing({ layer }) }
				: {}
		/** a new frame straight on the page shown, picked, and brought into view when it would not be */
		const frameOnPage = (
			size: FrameSize,
			styles_: Readonly<Record<string, string>>,
			put: { readonly left?: string; readonly top?: string },
		) => {
			const page = shownPage()
			if (page === undefined) {
				return $.evolve({})
			}
			const { tops } = arranged(withComing(layers, $.model.coming ?? []), page.id)
			const fresh = `added-${minted}-frame`
			// SEEN, KIR-248: a new frame is a phone's size, 844 tall, and the person clicked
			// where they looked: its foot ran under the toolbar and off the stage. One that
			// does not fit what the stage shows is brought in whole, as far as 100%
			const fitted = () => {
				const { view, camera } = $.model
				const left = Number.parseFloat(put.left ?? "")
				const top = Number.parseFloat(put.top ?? "")
				if (view === null || Number.isNaN(left) || Number.isNaN(top)) {
					return {}
				}
				const foot = (top + size.height - camera.y) * camera.zoom
				const edge = (left + size.width - camera.x) * camera.zoom
				return foot <= view.height - 72 && edge <= view.width && top >= camera.y && left >= camera.x
					? {}
					: {
							camera: fitBounds(
								{ x: left, y: top, w: size.width, h: size.height },
								{ w: view.width, h: view.height },
								{ padding: 72, maxZoom: 1 },
							),
						}
			}
			return adding([
				{
					_tag: "AddLayer",
					layer: fresh,
					kind: "frame",
					home: { page: page.id },
					place: placeBetween(tops.at(-1)?.place ?? "", null),
					name: frameName(tops),
					styles: { ...styles_, ...put },
				},
			]).evolve({ selected: fresh, made, ...fitted() })
		}
		// what is carried, sized or drawn lands on whole pixels, unless this person would rather not
		const whole = $.model.pixelsOff?.includes("snap") !== true
		const farNudge = $.model.farNudge ?? FAR_NUDGE
		const togglePixels = (choice: PixelChoice) => {
			const off = $.model.pixelsOff ?? []
			const on = off.includes(choice)
			return $.evolve({
				pixelsOff: on ? off.filter((each) => each !== choice) : [...off, choice],
			}).run(KeepPixels.make({ choice, on }).pipe(Command.asNoop))
		}
		/** The clicks for a text that came to none, with this one. */
		const refusals = ($.model.refused ?? 0) + 1
		const addLayer = (
			kind: typeof Kind.Type,
			drawn?: {
				readonly box: Box
				readonly over: string | null
				readonly homes?:
					| ReadonlyArray<{ layer: string; x: number; y: number; slot?: Slot | null | undefined }>
					| undefined
			},
			// what else the page holds once it is added: the tool put down
			also: { readonly mode?: Mode; readonly marquee?: null } = {},
		) => {
			const pages = [...(canvas?.pages ?? [])].sort(byPlace)
			const page = pages.find((each) => each.id === $.model.page) ?? pages[0]
			if (page === undefined) {
				return $.evolve({ error: NOT_OPEN_YET, refused: refusals })
			}
			// the canvas as it will be: an add still on its way is counted and gone into as if read
			const planned = withComing(layers, $.model.coming ?? [])
			const { tops, inside } = arranged(planned, page.id)
			const picked = planned.find((layer) => layer.id === $.model.selected)
			// into the frame picked, or the one under the pointer; on empty canvas, a frame of its own
			const frame =
				drawn === undefined
					? homeFor(planned, picked, $.model.over ?? null)
					: homeFor(planned, undefined, drawn.over)
			// SEEN by a new person: a shape's tool made its shape at once, at a size and a place of
			// its own. Dragged out, it is where and as large as it was dragged; clicked, it is its
			// starting size around the click. `room` is what a frame made around it keeps about it
			const zoom = $.model.camera.zoom
			// a text is dragged out by its width alone (its height is its words'), and a press that
			// wandered a few pixels is a click: SEEN (KIR-637), a click made a box 48 px wide, and
			// its words wrapped to three lines
			const dragged =
				drawn !== undefined &&
				(kind === "text"
					? drawn.box.width >= TEXT_DRAG_LEAST
					: drawn.box.width >= 4 && drawn.box.height >= 4)
			// a shape clicked is put around the click; a text's words start where it was clicked
			const centred = !dragged && kind !== "text"
			const size =
				drawn === undefined || !dragged
					? // a text clicked grows with its words, on one line; dragged, it keeps its width and wraps
						kind === "text"
						? { width: "max-content" }
						: {}
					: {
							width: `${Math.round(drawn.box.width / zoom)}px`,
							// a text's height is its words'
							...(kind === "text"
								? {}
								: {
										height: `${Math.round(drawn.box.height / zoom)}px`,
										// and stays as drawn in a frame that has too little room
										"flex-shrink": "0",
									}),
						}
			const spot = (room: number, half: { x: number; y: number }) =>
				drawn === undefined
					? undefined
					: {
							left: `${Math.round($.model.camera.x + drawn.box.x / zoom - room - (centred ? half.x : 0))}px`,
							top: `${Math.round($.model.camera.y + drawn.box.y / zoom - room - (centred ? half.y : 0))}px`,
						}
			// SEEN by a new person: what was added on empty canvas appeared at the far top left, not
			// where they were looking. A new frame is put in the middle of what the stage shows, each
			// a step from the last so two never hide one another; unmeasured, it waits in the row
			const inView = (nth: number, half: { x: number; y: number }) => {
				const { view, camera } = $.model
				if (view === null) {
					return undefined
				}
				const step = (nth % 8) * 24
				return {
					left: `${Math.round(camera.x + view.width / 2 / camera.zoom - half.x + step)}px`,
					// one taller than what is shown starts just under the top edge, its name in view
					top: `${Math.round(camera.y + Math.max(48, view.height / 2 - half.y * camera.zoom) / camera.zoom + step)}px`,
				}
			}
			if (frame === undefined && kind !== "frame") {
				const start = STARTS[kind]
				const around = `around-${minted}`
				const fresh = `${around}-${start.kind}`
				return adding([
					{
						_tag: "AddLayer",
						layer: around,
						kind: "frame",
						home: { page: page.id },
						place: placeBetween(tops.at(-1)?.place ?? "", null),
						// a frame of its own, named as one: the shape in it keeps the name it was made with
						name: wrapperName(tops),
						styles: {
							...AROUND,
							...(spot(AROUND_ROOM, SHAPE_HALF) ?? inView(tops.length, AROUND_HALF) ?? {}),
						},
					},
					{
						_tag: "AddLayer",
						layer: fresh,
						kind: start.kind,
						home: { parent: around },
						place: placeBetween("", null),
						...(start.name === "" ? {} : { name: start.name }),
						content: start.content,
						styles: { ...start.styles, ...size },
					},
				]).evolve({ selected: fresh, made, ...writing(start.kind, fresh), ...also })
			}
			if (frame === undefined) {
				// only a frame sits straight on a page. Drawn, it is plain and as large as it was drawn,
				// or as the preset last picked; added without a place, it stacks what is added to it
				// the same way
				const drew =
					drawn === undefined
						? null
						: dragged
							? {
									width: Math.round(drawn.box.width / zoom),
									height: Math.round(drawn.box.height / zoom),
								}
							: presetNamed($.model.preset)
				return frameOnPage(
					drew ?? { width: 2 * SCREEN_HALF.x, height: 2 * SCREEN_HALF.y },
					drew === null ? SCREEN : plainFrame(drew),
					spot(0, { x: 0, y: 0 }) ?? inView(tops.length, SCREEN_HALF) ?? {},
				).evolve(also)
			}
			const start = STARTS[kind]
			const fresh = `added-${minted}-${start.kind}`
			// SEEN by a new person: a shape dragged out over a frame joined the end of its stack, not
			// where it was dragged. The person said where: it is placed there by its offsets, from
			// the frame's corner, and the frame is made the origin of them. A frame that lays its
			// layers out takes it into its flow instead, at the place nearest to where it was drawn
			const home = drawn?.homes?.find((each) => each.layer === frame)
			const slot = home?.slot ?? null
			const within =
				drawn === undefined || home === undefined || slot !== null
					? {}
					: {
							position: "absolute",
							left: `${Math.round((drawn.box.x - home.x) / zoom - (centred ? SHAPE_HALF.x : 0))}px`,
							top: `${Math.round((drawn.box.y - home.y) / zoom - (centred ? SHAPE_HALF.y : 0))}px`,
						}
			return adding([
				{
					_tag: "AddLayer",
					layer: fresh,
					kind: start.kind,
					home: { parent: frame },
					place:
						slot === null
							? placeBetween(inside(frame).at(-1)?.place ?? "", null)
							: placeIn(inside(frame), slot),
					...(start.name === "" ? {} : { name: start.name }),
					content: start.content,
					styles: { ...start.styles, ...size, ...within },
				},
				...(home === undefined || slot !== null
					? []
					: anchors([...planned, { id: fresh, parent: frame, styles: {} }], [fresh])),
				// SEEN: a layer added to a frame went to the end of its stack, not where the person
				// was looking, and nothing said why: said as it lands
			]).evolve({
				selected: fresh,
				made,
				...(home === undefined ? { stacking: $.model.stacking ?? "saying" } : {}),
				...writing(start.kind, fresh),
				...also,
			})
		}
		// A tool pressed: taken in hand, to be put down on the canvas; pressed again while in hand
		// it adds at once, at its starting size, so anything is still made without a pointer
		// SEEN by a new person: the text tool made its text at once, at a place of its own; their
		// click to put it where they wanted took its caret away, and the words they typed then
		// worked the tools' keys. Text is put down as a shape is: where they click, or as wide as
		// they drag; the tool pressed again adds it at once
		// SEEN: the text tool pressed twice made two texts. Pressed twice, it is taken in hand and
		// then adds one
		const take = (kind: typeof Kind.Type) =>
			armedOf($.model.mode) === kind
				? addLayer(kind, undefined, kind === "text" ? {} : { mode: Mode.Idle() })
				: enter(Mode.Armed({ shape: kind }))
		// an edit sent, and its answer: refused or not, and the layers it added, if any
		const editing = (changes: ReadonlyArray<Change>, asked: ReadonlyArray<string>) => {
			const added = asked.length === 0 ? {} : { added: asked }
			const answered = {
				onSuccess: (outcomes: ReadonlyArray<typeof CanvasOutcome.Type>) => {
					const refused = outcomes.find((outcome) => outcome !== "applied" && outcome !== "nothing")
					return DesignPageMessage.Edited({
						reason:
							refused === undefined ? null : (REFUSED.get(refused) ?? "That could not be done."),
						...added,
					})
				},
				onFailure: (failure: Parameters<typeof failureText>[0]) =>
					DesignPageMessage.Edited({ reason: failureText(failure), ...added }),
			}
			const edit = { id: $.props.id, changes }
			// what is about a layer on its way goes after the add that makes it
			return asked.length > 0 || areAbout(changes, $.model.coming ?? [])
				? EditNewLayers.make(edit).pipe(Command.match(answered))
				: EditCanvas.make(edit).pipe(Command.match(answered))
		}
		/** the text being typed in, with what it holds as typed so far and the part of it picked */
		const typedNow = () => typedIn($.model.mode, layers.map(writtenBy($.model.written ?? null)))
		// type and color go on the words picked, while some are; on a whole text, over its parts' own
		const edit = (changes: ReadonlyArray<Change>) => {
			// SEEN: a gradient typed where a color goes was kept as the color's text and drew nothing.
			// What is no color is not sent: the field keeps what it had, and says why
			if (
				changes.some(
					(change) =>
						change._tag === "SetStyle" &&
						change.value !== null &&
						notAColour(change.prop, change.value),
				)
			) {
				return $.evolve({ error: NOT_A_COLOUR, refusals: ($.model.refusals ?? 0) + 1 })
			}
			const typing = typedNow()
			const { sent, rich } = divided(changes, layers, typing)
			const next =
				rich !== null && sent.length === 0
					? $.evolve({ error: null })
					: $.evolve({ error: null, steps: cleared }).run(editing(sent, []))
			return rich === null || typing === null
				? next
				: next
						.evolve({
							mode: (mode) => wordsTyped(mode, typing.layer.id, rich.content, rich.runs),
						})
						.run(DrawText.make({ layer: typing.layer.id, ...rich, part: typing.part }))
		}
		/** The names given here a moment ago, so that a button pressed twice gives two. */
		const given = () => ($.model.given ?? []).map((name) => ({ name }))
		const taken = () => [...tokensOf(canvas), ...given()]
		const naming = (changes: ReadonlyArray<Change>) =>
			edit(changes).evolve({
				given: [
					...($.model.given ?? []),
					...changes.flatMap((change) =>
						change._tag === "SetToken"
							? [change.token]
							: change._tag === "SetTextStyle"
								? [change.style]
								: [],
					),
				],
			})
		/** ⌘B, ⌘I and ⌘U on the words picked, or on the whole text while only the caret is in it. */
		const mark = (how: TextMark) => {
			const typing = typedNow()
			if (typing === null) {
				return $.model
			}
			const [prop, value] = marked(typing, how)
			return edit([{ _tag: "SetStyle", layer: typing.layer.id, prop, value }])
		}
		// layers added: on their way until the answer, which waits for the canvas read to hold them
		const adding = (changes: ReadonlyArray<Change>) => {
			const coming = comingOf(changes)
			const unread = ($.model.coming ?? []).filter(
				(each) => !layers.some((layer) => layer.id === each.id),
			)
			return $.evolve({ error: null, steps: cleared, coming: [...unread, ...coming] }).run(
				editing(
					changes,
					coming.map((each) => each.id),
				).pipe(Command.afterRefetch(READ_BACK)),
			)
		}
		// the selected layer one step back or forward among the layers beside it
		// a press picks one layer; with shift it adds to the layers picked, or takes one away
		// a drawing the pen could have drawn shows its points, to be carried
		const openPoints = (id: string) => {
			const layer = layers.find((each) => each.id === id)
			const read =
				layer === undefined || layer.kind !== "vector" || layer.locked
					? undefined
					: pathIn(layer.content)
			return read === undefined || readFile($.queries)?.archived === true
				? $.model
				: enter(
						Mode.Editing({
							points: {
								layer: id,
								closed: read.closed,
								points: [...read.points],
								held: null,
								current: null,
							},
						}),
					).evolve({ selected: id, also: { with: id, layers: [] } })
		}
		// the points as they are now, written: the path, and the drawing fit around it in place
		const writePoints = (editing: Points, layer: Layer) => {
			const shaped = reshaped(layer.content, editing.points, editing.closed)
			const after = pathIn(shaped.content)
			const changes = refitted(layer, shaped.content, shaped.box)
			return (changes.length === 0 ? $.evolve({}) : edit(changes)).evolve({
				mode:
					after === undefined
						? Mode.Idle()
						: Mode.Editing({ points: { ...editing, points: [...after.points], held: null } }),
			})
		}
		const pick = (layer: string | null, shift: boolean) => {
			const picked =
				shift && layer !== null
					? widened($.model.selected, alsoOf($.model), layer)
					: { selected: layer, also: [] }
			return $.evolve({
				selected: picked.selected,
				also: { with: picked.selected, layers: [...picked.also] },
				mode: pointsClosed,
				picking: null,
				tint: null,
				recolor: null,
				resizing: null,
				// a pick, on the canvas or in the list, is the press that puts the stacking hint away
				...hintRested($.model.stacking),
			})
		}
		/** The layers picked as a resize begins: as the stage found them, where they were measured. */
		const beganWith = (found: ReadonlyArray<Found>): ReadonlyArray<Began> => {
			const { box, lie, alsoBoxes, camera } = $.model
			if (selected === undefined || selected.locked || box === null || lie === null) {
				return []
			}
			const { zoom } = camera
			const also = alsoOf($.model)
			const middleOf = (at: Box) => ({
				x: (at.x + at.width / 2) / zoom,
				y: (at.y + at.height / 2) / zoom,
			})
			const lead = found.find((each) => each.layer === selected.id)
			return [
				{
					layer: selected.id,
					width: lie.width / zoom,
					height: lie.height / zoom,
					turn: lead?.turn ?? 0,
					place: lead?.place ?? null,
					middle: middleOf(box),
					lies: lie.turn,
				},
				...alsoBoxes.flatMap(({ layer, box: at }) => {
					const drawn = found.find((each) => each.layer === layer)
					return drawn === undefined || !also.includes(layer)
						? []
						: [{ ...drawn, middle: middleOf(at), lies: drawn.turn }]
				}),
			]
		}
		/** How large each layer picked is drawn, in the canvas's pixels; none that is locked. */
		const pickedSizes = () => {
			const { box, lie, alsoBoxes, camera } = $.model
			const also = alsoOf($.model)
			return [
				...(selected === undefined || (lie ?? box) === null
					? []
					: [{ layer: selected.id, ...(lie ?? box ?? { width: 0, height: 0 }) }]),
				...alsoBoxes.flatMap((each) =>
					also.includes(each.layer) ? [{ layer: each.layer, ...each.box }] : [],
				),
			].map(({ layer, width, height }) => ({
				layer,
				width: width / camera.zoom,
				height: height / camera.zoom,
			}))
		}
		/** Copies made by a carry, added in one edit and picked in place of the layers they are of. */
		/** The frames folded in the list from now on, kept in this browser when they are others. */
		const folds = $.model.folded ?? NONE_FOLDED
		const fold = (folded: ReadonlyArray<string>) =>
			folded === folds
				? $.evolve({})
				: $.evolve({ folded: [...folded] }).run(
						KeepFolds.make({ design: $.props.id, folded: [...folded] }).pipe(Command.asNoop),
					)
		const addCopies = (changes: ReadonlyArray<Change>, copies: ReadonlyArray<string>) => {
			const [first] = copies
			return (first === undefined ? $.evolve({}) : adding(changes)).evolve({
				drag: released,
				made,
				...(first === undefined
					? {}
					: { selected: first, also: { with: first, layers: copies.slice(1) } }),
			})
		}
		/** Several picked together, the first the one the inspector shows; none changes nothing. */
		const pickAll = (found: ReadonlyArray<string>) => {
			const [first] = found
			return first === undefined
				? $.evolve({})
				: $.evolve({
						selected: first,
						also: { with: first, layers: found.filter((each) => each !== first) },
						picking: null,
						tint: null,
						recolor: null,
						resizing: null,
					})
		}
		/** A text opened to be written in, its caret where it was pressed; an archived one is picked. */
		const openText = (layer: string, at?: { readonly x: number; readonly y: number }) =>
			readFile($.queries)?.archived === true || !typable(layer)
				? $.evolve({ selected: ownerOf(layer), refused: refusals })
				: enter(Mode.Typing(at === undefined ? { layer } : { layer, at })).evolve({
						selected: ownerOf(layer),
					})
		const showPage = (page: string) => $.evolve({ page, selected: null, camera: FIRST_VIEW })
		/** The layer a menu opens for is picked, unless it is among those picked: it is then for them all. */
		const menuFor = (layer: string | null) =>
			(layer !== null && [$.model.selected, ...alsoOf($.model)].includes(layer)
				? $.evolve({})
				: pick(layer, false)
			).evolve({ choice: { menu: $.model.choice?.menu ?? contextMenuClosed, under: [] } })
		/** What is picked, as the canvas holds it: the selected layer and those beside it. */
		const pickedLayers = () =>
			layers.filter((each) => each.id === selected?.id || alsoOf($.model).includes(each.id))
		/** What is picked in the flow of the selected layer's frame, a place earlier or later there. */
		const steppedIn = (way: 1 | -1) => {
			if (selected === undefined || selected.parent === null) {
				return []
			}
			const frame = layers.find((each) => each.id === selected.parent)?.styles ?? {}
			const back = laysOut(frame) && (frame["flex-direction"] ?? "").endsWith("-reverse")
			return movedAlong(
				arranged(layers, selected.page ?? undefined)
					.inside(selected.parent)
					.filter((each) => !isAbsolute(each.styles)),
				pickedLayers().map((each) => each.id),
				back ? (way === 1 ? -1 : 1) : way,
			)
		}
		/** Every layer picked leaves its frame's flow; when all have, they join it again. */
		/** Every picked layer sized another way along these axes: one edit. */
		const sizedTo = (axes: ReadonlyArray<"width" | "height">, as: Sizing) => {
			const { spots, lie, camera } = $.model
			const changes = pickedLayers().flatMap((layer) => {
				const parent = parentOf(layer)
				const spot = spots.find((each) => each.layer === layer.id)
				const room = isAbsolute(layer.styles) ? spot?.room : spot?.inner
				const empty =
					layer.kind === "frame" &&
					arranged(layers, layer.page ?? selected?.page ?? undefined)
						.inside(layer.id)
						.every((each) => each.hidden)
				return layer.locked
					? []
					: axes.flatMap((axis) =>
							sizedAs(
								layer,
								parent,
								axis,
								as,
								spot?.[axis] ??
									(layer.id === selected?.id && lie !== null ? lie[axis] / camera.zoom : null),
								room?.[axis] ?? null,
								empty,
							).flatMap(([prop, value]) =>
								(layer.styles[prop] ?? "") === value
									? []
									: [
											{
												_tag: "SetStyle" as const,
												layer: layer.id,
												prop,
												value: value === "" ? null : value,
											},
										],
							),
						)
			})
			return changes.length === 0 || readFile($.queries)?.archived === true
				? $.evolve({})
				: edit(changes)
		}
		const toggleAbsolute = () => {
			const held = pickedLayers().filter((each) => each.parent !== null && !each.locked)
			if (held.length === 0 || readFile($.queries)?.archived === true) {
				return $.model
			}
			const { spots } = $.model
			const going = held.filter((each) => !isAbsolute(each.styles))
			return edit(
				going.length === 0
					? intoFlow(held, spots, (frame) =>
							arranged(layers, selected?.page ?? undefined).inside(frame),
						)
					: [
							...outOfFlow(going, spots),
							...anchors(
								layers,
								going.map((each) => each.id),
							),
						],
			)
		}
		const order = (direction: 1 | -1, end = false) => {
			if (selected === undefined) {
				return $.model
			}
			const { tops, inside } = arranged(layers, selected.page ?? undefined)
			const beside = selected.parent === null ? tops : inside(selected.parent)
			const at = beside.findIndex((each) => each.id === selected.id)
			const over = beside[at + direction]
			if (at === -1 || over === undefined) {
				return $.model
			}
			const past = end ? (direction === 1 ? beside.length - 1 : 0) : at + direction
			const there = beside[past]?.place ?? over.place
			const place =
				direction === 1
					? placeBetween(there, beside[past + 1]?.place ?? null)
					: placeBetween(beside[past - 1]?.place ?? "", there)
			const home =
				selected.parent === null ? { page: selected.page ?? "" } : { parent: selected.parent }
			return edit([{ _tag: "MoveLayer", layer: selected.id, home, place }])
		}
		// the frame a new layer goes in: the selected frame, or the one the selected layer is in
		const frameOf = () => holderFor(layers, selected)
		/** Keeps pictures with the design, and puts those kept at the spot once they are. */
		const bring = (pictures: ReadonlyArray<GivenFile>, spot: PictureSpot) =>
			readFile($.queries)?.archived === true
				? $.model
				: pictures.length === 0
					? $.evolve({ error: "Only a picture can be put on a canvas." })
					: $.evolve({ error: null }).run(
							BringPictures.make({ id: $.props.id, pictures }).pipe(
								Command.map((brought) => DesignPageMessage.BroughtPictures({ brought, spot })),
							),
						)
		/** Where the middle of what the stage shows is on the page; null before it has said its size. */
		const middleShown = () => {
			const { view, camera } = $.model
			return view === null
				? null
				: {
						x: camera.x + view.width / 2 / camera.zoom,
						y: camera.y + view.height / 2 / camera.zoom,
					}
		}
		/** Into the frame picked, as any layer goes; with none, in the middle of what the stage shows. */
		const pictureSpot = (): PictureSpot => {
			const frame = frameOf()
			return frame === undefined
				? PictureSpot.Free({ at: middleShown() })
				: PictureSpot.Into({ frame })
		}
		// HTML drawn at the end of a frame or of the page shown; what it draws is then selected
		const paste = (home: { readonly parent: string } | { readonly page: string }, html: string) =>
			$.evolve({ error: null, steps: cleared }).run(pasting(home, html))
		const pasting = (home: { readonly parent: string } | { readonly page: string }, html: string) =>
			PasteCanvas.make({ id: $.props.id, home, html }).pipe(
				Command.match({
					onSuccess: (done) =>
						DesignPageMessage.Added({ layer: done.layers[0] ?? null, reason: null }),
					onFailure: (failure) =>
						DesignPageMessage.Added({ layer: null, reason: failureText(failure) }),
				}),
			)
		/**
		 * HTML put where it is asked for. What may hold layers copied in another design app is first
		 * read for them: they go in the frame picked, else on the page, as frames of their own.
		 */
		const pasted = (html: string, near: string | null) => {
			const picked = frameOf()
			const page = shownPage()
			if (
				!mayHoldLayers(html) ||
				readFile($.queries)?.archived === true ||
				(picked === undefined && page === undefined)
			) {
				return pastedHtml(html, near)
			}
			const home = picked === undefined ? { page: page?.id ?? "" } : { parent: picked }
			return $.evolve({ error: null }).run(
				ReadLayers.make({
					html,
					page: picked === undefined ? { middle: middleShown() } : null,
				}).pipe(Command.map((read) => DesignPageMessage.ReadLayers({ html, near, home, read }))),
			)
		}
		/** HTML as it is: in what is picked, else in the frame there, else on the page. */
		const pastedHtml = (html: string, near: string | null) => {
			// into what is selected, else into the frame in view: a page itself takes only frames
			const inView = layers.find(
				(each) => each.id === near && each.kind === "frame" && !each.deleted && !each.locked,
			)
			const frame = frameOf() ?? inView?.id
			const page = shownPage()
			if (readFile($.queries)?.archived === true || (frame === undefined && page === undefined)) {
				return $.model
			}
			// no frame to take it: the page takes frames, and for anything else its person is
			// told what to do, here, in their words
			if (frame === undefined && !pageTakes(html)) {
				return $.evolve({ error: NO_FRAME })
			}
			const home = frame === undefined ? { page: page?.id ?? "" } : { parent: frame }
			// its pictures on other sites are kept with the design first: a canvas shows only its own
			const elsewhere = picturesElsewhere(html)
			return elsewhere.length === 0
				? paste(home, html)
				: $.evolve({ error: null }).run(
						BringPictures.make({
							id: $.props.id,
							pictures: elsewhere.map((uri) => ({ name: nameElsewhere(uri), type: "", uri })),
						}).pipe(
							Command.map((brought) => DesignPageMessage.BroughtForPaste({ html, home, brought })),
						),
					)
		}
		/** Asks the browser for the clipboard, to paste it plainly or in one of the other ways. */
		const askClipboard = (way: PasteWay | undefined) => {
			const near = $.model.over ?? null
			return $.run(
				ReadClipboard.make().pipe(
					Command.map((held) =>
						DesignPageMessage.ReadClipboard({ held, near, ...(way !== undefined && { way }) }),
					),
				),
			)
		}
		/** Layers copied here, over themselves or in place of those picked. From elsewhere: as any paste. */
		const pastedOn = (html: string, near: string | null, way: PasteWay) => {
			if (readFile($.queries)?.archived === true) {
				return $.model
			}
			const copied = copiedHere(html, $.props.id, layers)
			const stem = `pasted-${minted}`
			if (way === "onTop") {
				const over = copied.length === 0 ? undefined : onTop(layers, copied, shownPage()?.id, stem)
				return over === undefined ? pasted(html, near) : addCopies(over.changes, over.made)
			}
			const picked = new Set([selected?.id, ...alsoOf($.model)])
			const put = instead(
				layers,
				copied,
				layers.filter((each) => picked.has(each.id)),
				stem,
			)
			return copied.length === 0
				? said(ONLY_COPIED_HERE)
				: put.made.length === 0
					? $.model
					: addCopies(put.changes, put.made)
		}
		/** Something that could not be done, in a toast. */
		const said = (title: string) =>
			$.send(ToastProvider, showToast({ id: "design:said", title, variant: "danger" }))
		// the path drawn, as a drawing in the frame its first point was put in, or in a frame of
		// its own when that was put where no frame was; the pen is put away
		const endPen = (closed: boolean) => {
			const pen = penOf($.model.mode)
			if (pen === null || pen.points.length < 2) {
				return $.evolve({ mode: penAway })
			}
			if (pen.onto !== undefined) {
				const { onto } = pen
				const layer = layers.find((each) => each.id === onto.layer)
				const read = layer === undefined ? undefined : pathIn(layer.content)
				if (layer === undefined || read === undefined) {
					return $.evolve({ mode: penAway })
				}
				const points = drawnPoints(pen.points, read.box, onto)
				const shaped = reshaped(layer.content, points, closed)
				const changes = refitted(layer, shaped.content, shaped.box)
				return (changes.length === 0 ? $.evolve({}) : edit(changes)).evolve({
					selected: layer.id,
					mode: penAway,
				})
			}
			if (pen.frame === null) {
				const page = shownPage()
				if (page === undefined) {
					return $.evolve({ mode: penAway })
				}
				// a change of the page's own, as any paste is: nothing is left to redo
				return paste({ page: page.id }, framedDrawingOf(pen.points, closed, "Path")).evolve({
					mode: penAway,
				})
			}
			// One edit, so one undo takes all of it back: the drawing, read as the board reads it, and
			// with it the frame made the origin of what is placed in it by offsets, when it was not.
			const held = pen.frame
			const frame = layers.find((each) => each.id === held.id)
			const read = fromHtml(drawingOf(pen.points, closed, held))
			const [drawing] = typeof read === "string" ? [] : read.layers
			if (drawing === undefined) {
				return $.evolve({ mode: penAway })
			}
			const { inside } = arranged(layers, frame?.page ?? undefined)
			const fresh = `added-${minted}-${drawing.kind}`
			return edit([
				...(frame !== undefined && (frame.styles.position ?? "static") === "static"
					? [{ _tag: "SetStyle" as const, layer: frame.id, prop: "position", value: "relative" }]
					: []),
				{
					_tag: "AddLayer",
					layer: fresh,
					kind: drawing.kind,
					home: { parent: held.id },
					place: placeBetween(inside(held.id).at(-1)?.place ?? "", null),
					name: drawing.name,
					content: drawing.content,
					styles: Object.fromEntries(drawing.styles),
				},
			]).evolve({ selected: fresh, made, mode: penAway })
		}
		// another use of the canvas starts: what the one left holds is kept or let go as
		// `leaving` says, in this one place
		const enter = (next: Mode) => {
			if (leaving($.model.mode) === "keep-path") {
				return endPen(false).evolve({ mode: next })
			}
			// a text left before it was open says nothing as it goes: the words typed for it are kept here
			const { mode: left, held } = $.model
			const text =
				((left._tag === "Typing" && left.words === undefined) || left._tag === "Ending") &&
				held.trim() !== ""
					? withComing(layers, $.model.coming ?? []).find((each) => each.id === left.layer)
					: undefined
			return text === undefined
				? $.evolve({ mode: next })
				: edit(wordsTypedIn(text, { content: held })).evolve({
						mode: next,
						held: "",
						written: {
							layer: text.id,
							content: held,
							runs: undefined,
							was: text.content,
							wasRuns: text.runs,
						},
					})
		}
		const shownPage = () => pageShown(canvas?.pages ?? [], $.model.page)
		/**
		 * The camera as the first measure leaves it. It waits for the places this browser kept; then a
		 * page the person left somewhere is put back there (never somewhere with nothing of the page
		 * in it), and any other is brought in to the stage as before.
		 */
		const framedAs = (places: Places | undefined, view: NonNullable<(typeof $.model)["view"]>) => {
			if (places === undefined && $.model.framing === "waiting") {
				return {}
			}
			const all = openedOn(view)
			const page = shownPage()?.id
			const place = page === undefined ? undefined : places?.[page]
			if (
				$.model.framing === "waiting" &&
				place !== undefined &&
				all !== null &&
				stillOnPage(place, boardBox($.model.camera, all), view)
			) {
				return { camera: place, framing: "done" as const, fitted: FIRST_VIEW }
			}
			const framed = framedOnView($.model.camera, $.model.framing, all, view, FIRST_VIEW)
			return { ...framed, ...(framed.framing === $.model.framing ? {} : { fitted: framed.camera }) }
		}
		// The selected layer, or everything on the page, brought to fill the stage.
		const fit = (whole: boolean) => {
			const { view, camera, box } = $.model
			const fitted = whole || selected === undefined ? view?.all : box
			if (view === null || fitted === null || fitted === undefined) {
				return $.evolve({})
			}
			return $.evolve({
				camera: fitBounds(
					{
						x: fitted.x / camera.zoom + camera.x,
						y: fitted.y / camera.zoom + camera.y,
						w: fitted.width / camera.zoom,
						h: fitted.height / camera.zoom,
					},
					{ w: view.width, h: view.height },
					{ padding: 48, maxZoom: whole ? 1 : 2 },
				),
			})
		}
		// to a level, about the middle of what is picked or of the stage: your place is kept
		const zoomTo = (level: number) => {
			const { view, box, camera, alsoBoxes } = $.model
			const also = new Set(alsoOf($.model))
			const picked =
				selected === undefined || box === null
					? []
					: [box, ...alsoBoxes.flatMap((each) => (also.has(each.layer) ? [each.box] : []))]
			return $.evolve({ camera: zoomAt(camera, zoomPivot(view, picked), level) })
		}
		// one step in or out, or to 100%
		const zoom = (direction: 1 | -1 | 0) =>
			zoomTo(direction === 0 ? 1 : stepZoom($.model.camera.zoom, direction))
		// a copy of the selected layer beside it, with what is in it
		// the layers picked beside the selected one, in their order, drawn again after them
		const duplicate = () => {
			if (selected === undefined) {
				return $.model
			}
			const picked = new Set([selected.id, ...alsoOf($.model)])
			// an instance duplicated is another instance, with its own look and words
			if (picked.size === 1 && selected.master !== null) {
				const fresh = `${selected.id}-i${minted}`
				return edit(instanced(layers, selected, fresh)).evolve({ selected: fresh, made })
			}
			const beside = layers
				.filter(
					(each) =>
						picked.has(each.id) &&
						!each.deleted &&
						each.parent === selected.parent &&
						each.page === selected.page,
				)
				.toSorted(byPlace)
			if (beside.length === 0 || readFile($.queries)?.archived === true) {
				return $.model
			}
			const { changes, made: copies } = duplicatesOf(layers, beside, `copy-${minted}`)
			return addCopies(changes, copies)
		}
		// the layers picked, put in a new frame where the first of them stood
		/** Every layer picked given the styles `of` says for it; "" clears one. */
		const restyledAll = (of: (layer: Layer) => ReadonlyArray<readonly [string, string]>) =>
			selected === undefined
				? []
				: [selected.id, ...alsoOf($.model)].flatMap((id) => {
						const layer = layers.find((each) => each.id === id)
						return (layer === undefined ? [] : of(layer)).map(([prop, value]) => ({
							_tag: "SetStyle" as const,
							layer: id,
							prop,
							value: value === "" ? null : value,
						}))
					})
		/** The picked layers lined up by their edges or middles, or spread evenly. */
		const alignTo = (how: Alignment | Spread) => {
			const box = $.model.box
			if (selected === undefined || box === null || readFile($.queries)?.archived === true) {
				return $.model
			}
			const drawnAt = new Map([
				[selected.id, box],
				...$.model.alsoBoxes.map(({ layer, box: at }) => [layer, at] as const),
			])
			const picked = [selected.id, ...alsoOf($.model)].flatMap((id) => {
				const layer = layers.find((each) => each.id === id)
				const at = drawnAt.get(id)
				return layer === undefined || at === undefined
					? []
					: [{ id, box: at, styles: layer.styles, locked: layer.locked }]
			})
			const zoom = $.model.camera.zoom
			const changes =
				how === "across" || how === "down" ? spread(picked, how, zoom) : aligned(picked, how, zoom)
			if (changes.length > 0) {
				return edit(changes)
			}
			// nothing to move: said when that is because their frame lays them out
			return heldByFrame(picked, how) ? $.evolve({ error: HELD_BY_FRAME }) : $.model
		}
		/** One edit, unless it is more than a canvas takes at once: then it says so. */
		const atOnce = (changes: ReadonlyArray<Change>) =>
			changes.length > CANVAS_OPS
				? said(TOO_MANY)
				: changes.some((change) => change._tag === "AddLayer")
					? adding(changes)
					: edit(changes)
		/** The one frame picked, with what it holds, when its layout may be changed. */
		const flexible = () =>
			selected !== undefined &&
			alsoOf($.model).length === 0 &&
			selected.kind === "frame" &&
			selected.master === null &&
			!selected.locked &&
			readFile($.queries)?.archived !== true
				? {
						frame: selected,
						held: arranged(layers, selected.page ?? undefined).inside(selected.id),
					}
				: undefined
		/**
		 * With Keep proportions on and one layer picked, the other side that a width or a height
		 * typed or scrubbed takes along, so the layer keeps its shape.
		 */
		const alongside = (props: ReadonlyArray<string>, value: string) => {
			const [only] = props
			return selected !== undefined &&
				alsoOf($.model).length === 0 &&
				props.length === 1 &&
				(only === "width" || only === "height") &&
				($.model.eachSide ?? []).includes(KEEP_PROPORTIONS)
				? proportional(selected.styles, only, value)
				: undefined
		}
		/** The selected frame becomes a component to use again, or stops being one. */
		const toggleComponent = () =>
			selected === undefined || selected.kind !== "frame" || readFile($.queries)?.archived === true
				? $.model
				: edit([
						{
							_tag: "SetLayer",
							layer: selected.id,
							slot: "component",
							value: selected.component ? "" : "1",
						},
					])
		/** A frame is put around what is picked: laying it out, or leaving each layer where it is. */
		const wrap = (flex: boolean) => {
			if (selected === undefined || readFile($.queries)?.archived === true) {
				return $.model
			}
			const id = `frame-${minted}`
			const changes = wrapped(layers, [selected.id, ...alsoOf($.model)], $.model.spots, {
				id,
				flex,
			})
			return changes.length === 0
				? $.model
				: atOnce([
						...changes,
						...(changes.some(
							(change) => change._tag === "AddLayer" && change.styles?.["position"] === "absolute",
						)
							? anchors(layers, [selected.id])
							: []),
					]).evolve({
						selected: id,
						also: { with: null, layers: [] },
						made,
					})
		}
		/** A frame that lays nothing out starts to; anything else goes in a new frame that does. */
		const flexed = () => {
			const on = flexible()
			return on === undefined || laysOut(on.frame.styles)
				? wrap(true)
				: atOnce(addFlex(on.frame, on.held, $.model.within ?? null))
		}
		const unflexed = () => {
			const on = flexible()
			return on === undefined || !laysOut(on.frame.styles)
				? $.model
				: atOnce(removeFlex(on.frame, on.held, $.model.within ?? null))
		}
		// a text the canvas draws may be typed in: one kept, or one of the texts an instance gives words
		const typable = (id: string) => {
			const instance = layers.find((each) => each.id === ownerOf(id))
			return (
				id === ownerOf(id) ||
				textsOf(layers, instance?.master ?? "").some((text) => text.id === keptPart(id))
			)
		}
		// the copied look on every layer picked, as one edit: what it did not have goes
		const pasteStyles = () => {
			const copied = $.model.copiedStyles
			if (selected === undefined || copied === null) {
				return $.model
			}
			const picked = [selected.id, ...alsoOf($.model)].flatMap((id) => {
				const layer = layers.find((each) => each.id === id)
				return layer === undefined || layer.locked ? [] : [layer]
			})
			const ops = picked.flatMap((layer) => [
				...Object.keys(layer.styles)
					.filter((prop) => !(prop in copied))
					.map((prop) => ({ _tag: "SetStyle" as const, layer: layer.id, prop, value: null })),
				...Object.entries(copied)
					.filter(([prop, value]) => layer.styles[prop] !== value)
					.map(([prop, value]) => ({ _tag: "SetStyle" as const, layer: layer.id, prop, value })),
			])
			return ops.length === 0 ? $.model : edit(ops)
		}
		// every layer picked goes in one edit, but not a locked one
		const removePicked = () => {
			const gone =
				selected === undefined
					? []
					: [selected.id, ...alsoOf($.model)].filter(
							(id) => layers.find((each) => each.id === id)?.locked === false,
						)
			return gone.length === 0
				? $.model
				: edit(
						gone.map((id) => ({
							_tag: "SetLayer" as const,
							layer: id,
							slot: "deleted" as const,
							value: "1",
						})),
					).evolve({ selected: null })
		}
		// a comment opened: its layer selected and its page shown; opened again, it is let go
		const opened = (id: string) => {
			const thread = Option.getOrElse(AsyncResult.value($.queries.thread), () => [])
			const spot = thread.find((message) => message.id === id)?.spot
			const layer = layers.find((each) => each.id === spot?.item && !each.deleted)
			// its layer is gone: the page it was pinned on is shown, where its pin still is
			const open = openComment($.model.side)
			if (layer === undefined && spot?.place !== undefined && open !== id) {
				return $.evolve({
					side: opening(id),
					selected: null,
					page: spot.place.page,
					camera: centredOn($.model.camera, $.model.view, spot.place),
				})
			}
			return layer === undefined || open === id
				? $.evolve({ side: closed })
				: $.evolve({
						side: opening(id),
						selected: layer.id,
						page: pageOf(layers, layer) ?? $.model.page,
						picking: null,
						tint: null,
						recolor: null,
						resizing: null,
					})
		}
		// the selected layer at the size it is drawn at, whatever the zoom; none before it is drawn
		// With nothing picked, a page of one frame saves that frame: the stage reads where it is
		// drawn (KIR-252: Save as was off until a frame was picked, on a page of one)
		const lone = selected === undefined ? loneFrame(layers, shownPage()?.id) : undefined
		// every layer picked, the selected one first: a page of one frame is that frame with none
		const drawnNow = () => {
			const { box, camera, loneBox, alsoBoxes } = $.model
			const also = new Set(alsoOf($.model))
			const found =
				selected === undefined
					? lone === undefined || loneBox === undefined || loneBox === null
						? []
						: [{ layer: lone, box: loneBox }]
					: box === null
						? []
						: [
								{ layer: selected, box },
								...alsoBoxes.flatMap((each) => {
									const layer = layers.find((one) => one.id === each.layer)
									return layer === undefined || !also.has(each.layer)
										? []
										: [{ layer, box: each.box }]
								}),
							]
			return found.map(({ layer, box: at }) => ({
				layer,
				x: at.x,
				y: at.y,
				width: at.width / camera.zoom,
				height: at.height / camera.zoom,
			}))
		}
		const carriedFonts = () => fontSources(fontsOf(canvas))
		const bringingFonts = (from: FontsFrom, texts: ReadonlyArray<string>) =>
			BringFonts.make({ id: $.props.id, from }).pipe(
				Command.map((brought) => DesignPageMessage.BroughtFonts({ brought, texts })),
			)
		// a picture is cut from the whole frame its layer is in, which gives it its place and type
		const framesHtml = (layer: string) => framesOf(engineCanvas(canvas), [layer]).html
		const takenPicture = () => {
			const [first] = drawnNow()
			return first === undefined
				? undefined
				: {
						html: framesHtml(first.layer.id),
						layer: first.layer.id,
						width: first.width,
						height: first.height,
						fonts: carriedFonts(),
					}
		}
		const save = (name: string, files: ReadonlyArray<ExportFile>) =>
			files.length === 0
				? $.model
				: $.evolve({ error: null }).run(
						ExportLayers.make({
							name: baseName(name),
							files: namedApart(files),
							fonts: carriedFonts(),
						}).pipe(Command.map((saved) => DesignPageMessage.Exported({ saved }))),
					)
		// its size as the browser laid it out, which the one picked is read with; the box the stage
		// measured is in whole pixels of the screen, so words given it could break a line early
		const laidOut = (layer: string, box: Size): Size => {
			const read = (side: "width" | "height") =>
				layer === selected?.id ? Number.parseFloat($.model.computed[side] ?? "") : Number.NaN
			const [width, height] = [read("width"), read("height")]
			return width > 0 && height > 0 ? { width, height } : box
		}
		// each layer picked, each way asked: an SVG only of a drawing, which is its own markup
		const saveAs = (settings: ReadonlyArray<ExportSetting>) => {
			const drawn = drawnNow()
			const [first] = drawn
			return first === undefined
				? $.model
				: save(
						first.layer.name,
						drawn.flatMap(({ layer, width, height }) => {
							const formats = formatsFor(layer.kind, $.model.formats ?? [])
							return settings.flatMap((setting): ReadonlyArray<ExportFile> => {
								const html =
									setting.as === "svg"
										? standing(layer.content, { width, height })
										: setting.as === "html"
											? aloneHtml(
													engineCanvas(canvas),
													layer.id,
													laidOut(layer.id, { width, height }),
												)
											: framesHtml(layer.id)
								return html === undefined || !formats.includes(setting.as)
									? []
									: [
											{
												name: `${baseName(layer.name)}${setting.suffix}`,
												as: setting.as,
												scale: scaleOf(setting.size, { width, height }),
												pages: [{ html, layer: layer.id, width, height }],
											},
										]
							})
						}),
					)
		}
		const copyPng = () => {
			const picture = takenPicture()
			return picture === undefined
				? $.model
				: $.run(
						CopyLayerPng.make(picture).pipe(
							Command.map((how) =>
								DesignPageMessage.CopySettled({
									title: PNG_COPIED[how],
									copied: how === "copied",
								}),
							),
						),
					)
		}
		// a link to the file, the page shown or the layer picked: with no layer picked, the page's
		const copyLinkTo = (of: LinkTo) => {
			const page = shownPage()?.id
			const asked = of === "layer" && selected === undefined ? "page" : of
			return $.run(
				CopyText.make({
					text: designHref($.props.id, {
						...(asked === "file" || page === undefined ? {} : { page }),
						...(asked === "layer" && selected !== undefined ? { layer: selected.id } : {}),
					}),
					here: true,
					title: linkCopied(LINK_OF[asked]),
				}),
			)
		}
		const copyCode = (as: Code) => {
			const drawn = engineCanvas(canvas)
			const layer = selected === undefined ? undefined : drawn.layers.get(selected.id)
			const text = layer === undefined ? undefined : codeOf(drawn, layer, as, siteOrigin())
			return text === undefined ? $.model : $.run(CopyText.make({ text, title: CODE_COPIED[as] }))
		}
		return DesignPageMessage.match(message, {
			Pasted: ({ html, near }) => pasted(html, near),
			BroughtForPaste: ({ html, home, brought }) => {
				const pasted = paste(home, withKept(html, brought))
				const left = leftBehind(brought)
				return left === undefined
					? pasted
					: pasted.send(
							ToastProvider,
							showToast({ id: "pictures:left", title: left, variant: "danger" }),
						)
			},
			ReadLayers: ({ html, near, home, read }) =>
				ReadAs.match(read, {
					Plain: () => pastedHtml(html, near),
					Unread: ({ reason }) => said(reason),
					Layers: (layers) => {
						const drawn = paste(home, layers.html)
						const title = cameWithout(layers)
						return title === undefined
							? drawn
							: drawn.send(ToastProvider, showToast({ id: "layers:left", title }))
					},
				}),
			ClickedExport: ({ as, scale }) =>
				saveAs([{ as, size: ExportSize.Times({ by: scale }), suffix: "" }]),
			ChangedExports: ({ layer, settings }) =>
				$.evolve({ exports: { ...$.model.exports, [layer]: settings } }),
			ClickedExportAll: () =>
				selected === undefined ? $.model : saveAs($.model.exports?.[selected.id] ?? [FIRST_EXPORT]),
			ClickedCombinedPdf: () => {
				const frames = asRead(drawnNow().filter(({ layer }) => layer.kind === "frame"))
				return save(readFile($.queries)?.title ?? "", [
					{
						name: baseName(readFile($.queries)?.title ?? ""),
						as: "pdf",
						scale: 2,
						pages: frames.map(({ layer, width, height }) => ({
							html: framesHtml(layer.id),
							layer: layer.id,
							width,
							height,
						})),
					},
				])
			},
			ReadFormats: ({ made }) => $.evolve({ formats: made }),
			// said as a copy of its HTML is: in a toast, with why when the browser would not
			ClickedCopyPng: () => copyPng(),
			// its pictures go with it: read here, so the page pasted into need not reach this site
			ClickedCopyHtml: () =>
				selected === undefined
					? $.model
					: $.run(CopyHtml.make({ html: aloneHtml(engineCanvas(canvas), selected.id) })),
			ClickedCopyCode: ({ as }) => copyCode(as),
			// what the copy key puts on the clipboard: every layer picked
			ClickedCopy: () =>
				selected === undefined
					? $.model
					: $.run(
							CopyText.make({
								text: copiedHtml(
									pickedHtml(engineCanvas(canvas), layers, [selected.id, ...alsoOf($.model)]),
									$.props.id,
								),
								title: "Copied",
							}),
						),
			ClickedPaste: () => askClipboard(undefined),
			ReadClipboard: ({ held, near, way }) =>
				Clipped.match(held, {
					Html: ({ html }) => (way === undefined ? pasted(html, near) : pastedOn(html, near, way)),
					Pictures: ({ pictures }) =>
						way === "instead" ? said(ONLY_COPIED_HERE) : bring(pictures, pictureSpot()),
					Nothing: () => said("The clipboard holds nothing a design takes."),
					Refused: () =>
						said(
							"Couldn't paste: the browser didn't allow the clipboard. The paste key still works.",
						),
				}),
			ClickedOpenImage: () =>
				selected === undefined || selected.kind !== "image"
					? $.model
					: $.run(OpenTab.make({ href: selected.content }).pipe(Command.asNoop)),
			CopySettled: ({ title, copied }) =>
				$.send(
					ToastProvider,
					showToast({ id: `copy:${title}`, title, variant: copied ? "success" : "danger" }),
				),
			Exported: ({ saved }) => (saved ? $.model : $.evolve({ error: "That could not be saved." })),
			// the first measure frames a design wider than the page; a view moved since stays
			Viewed: (view) => $.evolve({ view, ...framedAs($.model.places, view) }),
			// where this person last looked, read as the page opened: the place its page was left in is
			// put back once the stage has measured, unless that is no longer where anything is
			ReadPlaces: ({ places }) =>
				$.evolve({ places, ...($.model.view === null ? {} : framedAs(places, $.model.view)) }),
			Pinned: ({ pins }) => $.evolve({ pins: [...pins] }),
			// "Custom" changes nothing: the sizes stay as they are, to be typed over
			// a screen's size may run past the page: the next measure brings the frame in
			Screened: ({ width, height }) =>
				selected === undefined || width === ""
					? $.model
					: edit([
							{ _tag: "SetStyle", layer: selected.id, prop: "width", value: width },
							{
								_tag: "SetStyle",
								layer: selected.id,
								prop: heightProp(selected.styles),
								value: height,
							},
						]).evolve({ framing: "asked" }),
			ClickedComments: () => $.evolve({ side: toggled }),
			OpenedComment: ({ id }) => opened(id),
			// a pin opens its comment with the comments shown
			ClickedPin: ({ comment }) => opened(comment).evolve({ side: shown }),
			CanceledComment: () => $.evolve({ selected: null, side: closed }),
			ReadFolds: ({ folded }) => $.evolve({ folded: [...folded] }),
			ToggledFold: ({ frame }) => fold(foldToggled(folds, frame)),
			ShownPicked: ({ layer }) => fold(openedTo(folds, layers, layer)),
			RenamingLayer: ({ layer }) =>
				readFile($.queries)?.archived === true ? $.model : $.evolve({ renaming: layer }),
			// only the row still open takes its name: a field says its change as it leaves the page,
			// so after Escape closed it, and what it says then was given up
			RenamedLayer: ({ layer, name }) => {
				if ($.model.renaming !== layer) {
					return $.model
				}
				const held = layers.find((each) => each.id === layer)
				const named = name.trim()
				return held === undefined || named === held.name
					? $.evolve({ renaming: null })
					: edit([{ _tag: "SetLayer", layer, slot: "name", value: named }]).evolve({
							renaming: null,
						})
			},
			Naming: ({ step }) => {
				const next = stepNaming($.model.naming ?? NAME_SHOWN, step, $.props.id, (step) =>
					DesignPageMessage.Naming({ step }),
				)
				const named = $.evolve({ naming: next.naming }).run(...next.commands)
				return next.said === null
					? named
					: named.send(
							ToastProvider,
							showToast({ id: "file:refused", title: next.said, variant: "danger" }),
						)
			},
			ToggledFlag: ({ layer, slot }) => {
				const held = layers.find((each) => each.id === layer)
				return held === undefined || readFile($.queries)?.archived === true
					? $.model
					: edit([{ _tag: "SetLayer", layer, slot, value: held[slot] ? "" : "1" }])
			},
			DraggedOver: ({ mark }) => $.evolve({ drop: mark }),
			DroppedLayer: (drop) => {
				const layer = ownerOf(drop.layer)
				const own = layers.find((each) => each.id === layer)
				if (drop.copy === true) {
					const spot =
						own === undefined || readFile($.queries)?.archived === true
							? undefined
							: copiedTo(layers, own, ownerOf(drop.over), drop.where)
					if (own === undefined || spot === undefined) {
						return $.model
					}
					const { changes, made: copies } = copiesOf(
						layers,
						[{ layer: own, spot }],
						`copy-${minted}`,
					)
					return addCopies(changes, copies)
				}
				// one of the layers picked takes the others with it; a locked layer stays where it is
				const picked = [$.model.selected, ...alsoOf($.model)].flatMap((id) =>
					id === null ? [] : [ownerOf(id)],
				)
				const going = new Set(
					(picked.includes(layer) ? picked : [layer]).filter(
						(id) => layers.find((each) => each.id === id)?.locked === false,
					),
				)
				const over = ownerOf(drop.over)
				const moves = droppedTogether(layers, going, over, drop.where)
				return moves.length === 0 ||
					over === layer ||
					own?.locked !== false ||
					readFile($.queries)?.archived === true
					? $.model
					: edit(moves.map((move) => ({ _tag: "MoveLayer" as const, ...move })))
			},
			// carried and let go where it was: a frame that stacks its layers keeps their order,
			// so say how one is placed freely instead of leaving the person to guess
			LetGo: ({ layer, over, where }) =>
				stays(layers, ownerOf(layer), over === null ? null : ownerOf(over), where)
					? $.evolve({ stacking: "saying" })
					: $.model,
			PressedDuplicate: duplicate,
			// every layer picked goes, as with delete, but not a locked one
			CutLayer: () => {
				if (selected === undefined || readFile($.queries)?.archived === true) {
					return $.model
				}
				const gone = [selected.id, ...alsoOf($.model)].filter(
					(id) => layers.find((each) => each.id === id)?.locked === false,
				)
				return gone.length === 0
					? $.model
					: edit(
							gone.map((id) => ({
								_tag: "SetLayer" as const,
								layer: id,
								slot: "deleted" as const,
								value: "1",
							})),
							// the frame it was cut from is what stays selected: a paste then goes back into
							// it. With nothing selected the paste would aim at the bare page, which takes
							// only frames
						).evolve({ selected: gone.includes(selected.parent ?? "") ? null : selected.parent })
			},
			ClickedDuplicate: duplicate,
			PickedPictures: ({ pictures }) => bring(pictures, pictureSpot()),
			PressedPlacePicture: () =>
				$.set($.model).run(HtmlCommand.showPicker(PictureInput, () => DesignPageMessage.Pointed())),
			PastedPictures: ({ pictures }) => bring(pictures, pictureSpot()),
			// the spot is worked out now, in the page's own pixels: the canvas may move meanwhile
			DroppedPictures: ({ pictures, x, y, frame }) => {
				const { camera } = $.model
				return bring(
					pictures,
					frame === null
						? PictureSpot.Free({
								at: { x: camera.x + x / camera.zoom, y: camera.y + y / camera.zoom },
							})
						: PictureSpot.Within({
								frame: frame.id,
								x: (x - frame.x) / camera.zoom,
								y: (y - frame.y) / camera.zoom,
								room: frame.width / camera.zoom,
							}),
				)
			},
			BroughtPictures: ({ brought, spot }) => {
				const missed = missedWords(brought)
				const page = shownPage()
				const planned = withComing(layers, $.model.coming ?? [])
				const { tops, inside } = arranged(planned, page?.id)
				const { changes, picked } = pictureLayers(brought, spot, {
					page: page?.id ?? "",
					minted,
					last: (spot._tag === "Free" ? tops : inside(spot.frame)).at(-1)?.place ?? "",
					around: AROUND,
					room: AROUND_ROOM,
				})
				const [first, ...rest] = picked
				if (first === undefined) {
					return $.evolve({ error: missed ?? "The picture could not be added." })
				}
				// what is placed by offsets needs its frame to be their origin
				const origin =
					spot._tag === "Within"
						? anchors([...planned, { id: first, parent: spot.frame, styles: {} }], [first])
						: []
				const put = adding([...changes, ...origin]).evolve({
					selected: first,
					also: { with: first, layers: rest },
					made,
				})
				// in a toast: the page's own line of what went wrong goes as the ones kept are drawn
				return missed === undefined
					? put
					: put.send(
							ToastProvider,
							showToast({ id: "pictures:missed", title: missed, variant: "danger" }),
						)
			},
			PickedPage: ({ page }) => showPage(page),
			PickedLayer: ({ layer, shift }) => pick(layer, shift),
			// a press on a part drawn inside an instance picks the instance
			// a press on one of the layers picked together keeps them all, to be carried together
			PressedLayer: ({ layer, shift }) => {
				const owner = layer === null ? null : ownerOf(layer)
				const group = [$.model.selected, ...alsoOf($.model)]
				return !shift && owner !== null && group.length > 1 && group.includes(owner)
					? $.evolve({
							selected: owner,
							also: {
								with: owner,
								layers: group.flatMap((each) => (each === null || each === owner ? [] : [each])),
							},
							...hintRested($.model.stacking),
						})
					: pick(owner, shift)
			},
			Hovered: ({ layer }) => $.evolve({ hovered: layer }),
			Listed: ({ layers: under }) =>
				$.evolve({ choice: { menu: $.model.choice?.menu ?? contextMenuClosed, under } }),
			AskedMenu: ({ layer }) => menuFor(layer === null ? null : ownerOf(layer)),
			ChangedChoice: ({ menu }) => {
				const row = menu.open ? layerOfMenuRow(menu.target) : null
				const opened = row === null ? $.evolve({}) : menuFor(row)
				// closed, it forgets what was under the pointer: it is the layer menu again
				const under =
					menu.open && row === null && pageOfMenu(menu.target) === null
						? ($.model.choice?.under ?? [])
						: []
				return opened.evolve({ choice: { menu, under } })
			},
			ReadDeepPick: ({ on }) => $.evolve({ deep: on }),
			ToggledDeepPick: () => {
				const on = $.model.deep !== true
				return $.evolve({ deep: on }).run(KeepDeepPick.make({ on }).pipe(Command.asNoop))
			},
			BotWorked: (said) => $.evolve({ atWork: heard($.model.atWork ?? [], said) }),
			BotWaited: (over) => $.evolve({ atWork: waited($.model.atWork ?? [], over) }),
			ReadFarNudge: ({ px }) => $.evolve({ farNudge: px }),
			SetFarNudge: ({ px }) =>
				$.evolve({ farNudge: px }).run(KeepFarNudge.make({ px }).pipe(Command.asNoop)),
			ShownNudge: ({ open }) => $.evolve({ nudging: open }),
			ReadPixels: ({ off }) => $.evolve({ pixelsOff: off }),
			ToggledPixels: ({ choice }) => togglePixels(choice),
			ReadNumberZoom: ({ on }) => $.evolve({ digits: on }),
			ToggledNumberZoom: () => {
				const on = $.model.digits !== true
				return $.evolve({ digits: on }).run(KeepNumberZoom.make({ on }).pipe(Command.asNoop))
			},
			ReadCalmBots: ({ on }) => $.evolve({ calm: on }),
			ToggledCalmBots: () => {
				const on = $.model.calm !== true
				return $.evolve({ calm: on }).run(KeepCalmBots.make({ on }).pipe(Command.asNoop))
			},
			TappedLayer: ({ layer }) => {
				const owner = ownerOf(layer)
				return alsoOf($.model).length > 0 && $.model.selected === owner
					? pick(owner, false)
					: $.model
			},
			// a shape's tool in hand: the box is the shape being dragged out; given up, the tool stays
			Marquee: ({ box }) => {
				const shape = armedOf($.model.mode)
				return shape === null
					? $.evolve({ marquee: box })
					: $.evolve({
							marquee: box,
							mode: box === null ? Mode.Armed({ shape }) : Mode.Shaping({ shape, box }),
						})
			},
			// let go: the shape is made, and the tool is put down, the pointer in hand again
			Drew: ({ box, over, homes }) => {
				const shape = armedOf($.model.mode)
				return shape === null
					? $.model
					: // a text is open to be written in once put down: the add's own typing mode
						addLayer(
							shape,
							{ box, over, homes },
							shape === "text" ? { marquee: null } : { mode: Mode.Idle(), marquee: null },
						)
			},
			Guided: ({ lines }) => $.evolve({ guides: [...lines] }),
			Measuring: ({ lines }) => $.evolve({ measures: [...lines] }),
			// the first is selected, the rest picked beside it; a box around nothing lets go of what was
			Marqueed: ({ layers: swept, adds }) => {
				const was = [$.model.selected, ...alsoOf($.model)].flatMap((each) => each ?? [])
				const all = sweptWith(layers, was, swept, adds)
				return all.length === 0
					? pick(null, false)
					: pickAll(all).evolve({ mode: pointsClosed, ...hintRested($.model.stacking) })
			},
			Measured: ({ box, lie }) => {
				const { view, camera } = $.model
				const sought = box !== null && view !== null && $.model.seeking === $.model.selected
				return sought && $.model.selected !== null
					? $.evolve({ box, lie, seeking: null, camera: inView(camera, view, box) })
					: $.evolve({ box, lie })
			},
			Computed: ({ values }) => $.evolve({ computed: { ...values } }),
			MeasuredAlso: ({ boxes }) => $.evolve({ alsoBoxes: [...boxes] }),
			MeasuredSpots: ({ spots, held }) => $.evolve({ spots: [...spots], within: held ?? null }),
			ToggledAbsolute: toggleAbsolute,
			PickedConstraint: ({ axis, as }) => {
				const going = pickedLayers().filter(
					(each) =>
						each.parent !== null &&
						!each.locked &&
						isAbsolute(each.styles) &&
						constraintOf(each.styles, axis) !== as,
				)
				const changes = going.flatMap((each) => {
					const spot = $.model.spots.find((one) => one.layer === each.id)
					return spot?.room === undefined
						? []
						: Object.entries(
								constrained(
									each.styles,
									axis,
									as,
									axis === "x"
										? { near: spot.left, size: spot.width, room: spot.room.width }
										: { near: spot.top, size: spot.height, room: spot.room.height },
									each.kind === "image" || each.kind === "vector",
								),
							).flatMap(([prop, value]) =>
								(each.styles[prop] ?? "") === value
									? []
									: [
											{
												_tag: "SetStyle" as const,
												layer: each.id,
												prop,
												value: value === "" ? null : value,
											},
										],
							)
				})
				return changes.length === 0 || readFile($.queries)?.archived === true
					? $.model
					: edit([
							...changes,
							...anchors(
								layers,
								going.map((each) => each.id),
							),
						])
			},
			PickedLayout: ({ as }) => {
				const on = flexible()
				if (on === undefined || layoutKind(on.frame.styles) === as) {
					return $.model
				}
				if (as === "freeform") {
					return unflexed()
				}
				const display = {
					_tag: "SetStyle" as const,
					layer: on.frame.id,
					prop: "display",
					value: as,
				}
				// one that lays its layers out already only does it the other way
				return atOnce([
					...(laysOut(on.frame.styles) ? [] : addFlex(on.frame, on.held, $.model.within ?? null)),
					display,
				])
			},
			MeasuredLone: ({ box }) => $.evolve({ loneBox: box }),
			MeasuredGuided: ({ box }) => $.evolve({ guidedBox: box }),
			ToggledGuides: () => $.evolve({ guidesHidden: $.model.guidesHidden !== true }),
			ToggledRulers: () => $.evolve({ rulers: $.model.rulers !== true, guiding: null }),
			DraggedGuide: ({ axis, was, local, live }) => {
				const { camera } = $.model
				const at =
					local === null
						? null
						: Math.round((axis === "x" ? camera.x : camera.y) + local / camera.zoom)
				if (live) {
					return $.evolve({ guiding: { axis, was, at } })
				}
				const page = shownPage()
				const held = rulerGuidesIn(page?.guides)
				const next = guidesAfter(held, { axis, was, at })
				return page === undefined ||
					readFile($.queries)?.archived === true ||
					rulerGuidesText(next) === rulerGuidesText(held)
					? $.evolve({ guiding: null })
					: edit([
							{
								_tag: "SetPage",
								page: page.id,
								slot: "guides",
								value: rulerGuidesText(next),
							},
						]).evolve({ guiding: null })
			},
			ToggledPointers: () => $.evolve({ pointersHidden: $.model.pointersHidden !== true }),
			ToggledPins: () => $.evolve({ pinsHidden: $.model.pinsHidden !== true }),
			GuidesSet: ({ text }) =>
				selected === undefined || selected.kind !== "frame" || selected.locked
					? $.model
					: edit([{ _tag: "SetLayer", layer: selected.id, slot: "guides", value: text }]),
			Aligned: ({ how }) => alignTo(how),
			// someone who left takes their pointers with them
			// the canvas is read as it is at each pulse, from what this page last had: every edit
			// of this page's reads it too, so a nudge in the middle of one changes nothing
			Nudged: () =>
				$.set($.model).run(
					RereadCanvas.make({ id: $.props.id }).pipe(Command.as(DesignPageMessage.Reread())),
				),
			Reread: () => $.model,
			AskedLook: ({ look }) =>
				$.set($.model).run(
					DrawLook.make({
						look,
						selected: selected === undefined ? [] : [selected.id, ...alsoOf($.model)],
					}).pipe(Command.as(DesignPageMessage.LookDrawn())),
				),
			LookDrawn: () => $.model,
			PickedMint: ({ mint }) => $.evolve({ mint }),
			Here: ({ people }) =>
				$.evolve({
					here: people,
					points: (points) => points.filter((point) => people.includes(point.from)),
					following: (following) =>
						following !== undefined && following !== null && people.includes(following.person)
							? following
							: null,
				}),
			// Said in the canvas's own measure, so it lands on the same spot whatever each one's view.
			MovedPointer: ({ at, over }) => {
				const { camera } = $.model
				const aim =
					at === null
						? null
						: {
								x: Math.round(at.x / camera.zoom + camera.x),
								y: Math.round(at.y / camera.zoom + camera.y),
							}
				return $.evolve({ aim, over: over ?? null }).run(tell(saidOf($.model.drag), aim))
			},
			Pointed: () => $.model,
			PointedBy: ({ from, tab, at }) => {
				const read = Schema.decodeUnknownOption(CanvasPoint)(at)
				const points = pointsHeard($.model.points, { from, tab }, Option.getOrNull(read))
				const person = follows()
				return $.evolve({
					points,
					// heard from someone else, whoever is followed has gone nowhere
					...(person === null || person === from ? led(person, points) : {}),
				})
			},
			// comments are put away with the rest: they show again when asked for
			AskedPanels: ({ panels }) =>
				$.evolve({
					panels: panelsAsked($.model.panels ?? "shown", panels),
					side: Side.Inspector(),
				}),
			ShowedPanels: () => $.evolve({ panels: "shown" }),
			PressedPerson: ({ person }) =>
				$.evolve(led(follows() === person ? null : person, $.model.points)),
			StoppedFollowing: () => $.evolve({ following: null }),
			PutToolAway: () =>
				// a path begun is kept, as by Escape on the canvas
				((penOf($.model.mode)?.points.length ?? 0) > 1
					? endPen(false)
					: $.evolve({ mode: (mode) => disarmed(penAway(mode)), marquee: null })
				).run(backToCanvas()),
			LeaderPageRead: () => {
				const person = follows()
				return person === null ? $.model : $.evolve(led(person, $.model.points))
			},
			ViewMoved: () => $.run(tell(saidOf($.model.drag), $.model.aim)),
			PressedSay: () =>
				$.model.mode._tag === "Typing"
					? $.model
					: $.model.here.length < 2
						? said("No one else has this design open to say it to.")
						: enter(Mode.Saying({ words: "" })).run(
								HtmlCommand.focus(WordsField, () => DesignPageMessage.Pointed()),
							),
			SaidWords: ({ words }) => {
				if ($.model.mode._tag !== "Saying") {
					return $.model
				}
				const mode = Mode.Saying({ words: words.slice(0, WORDS_MOST) })
				return $.evolve({ mode }).run(tell(null, $.model.aim, wordsSaid(mode)))
			},
			EndedWords: ({ by }) => {
				if ($.model.mode._tag !== "Saying") {
					return $.model
				}
				const ended = $.evolve({ mode: saidEnded }).run(tell(null, $.model.aim, null))
				// left for another part of the page, the caret is there already
				return by === "leaving" ? ended : ended.run(backToCanvas())
			},
			// turned about its middle: the handle starts TURN_REACH above where it is drawn
			Turned: ({ phase, dx, dy, shift }) => {
				const lie = $.model.lie
				if (selected === undefined || lie === null || selected.locked) {
					return $.model
				}
				const began = turnBegan($.model.drag, phase === "start")
				// the handle stands off the layer's own top, itself turned as the layer was when pressed
				const turning = began ?? {
					from: turnOf(selected.styles.rotate),
					reach: lie.height / 2 + TURN_REACH,
					stood: lie.turn,
				}
				const by = along({ turn: turning.stood }, dx, dy)
				const degrees = turned(turning.from, turning.reach, by.dx, by.dy, shift)
				if (phase !== "end") {
					const gesture = { layer: selected.id, styles: { rotate: `${degrees}deg` } }
					return $.evolve({
						drag: dragging($.model.drag, Drag.Turning({ ...turning, said: gesture })),
					}).run(tell(gesture, $.model.aim))
				}
				const value = degrees === 0 ? null : `${degrees}deg`
				const moved = Math.abs(dx) >= 1 || Math.abs(dy) >= 1
				return (
					!moved || value === (selected.styles.rotate ?? null)
						? $.evolve({})
						: edit([{ _tag: "SetStyle", layer: selected.id, prop: "rotate", value }])
				)
					.evolve({ drag: released })
					.run(...untold())
			},
			DraggedHandle: ({ edge, phase, dx, dy, keep, centre, crop, found }) => {
				const zoom = $.model.camera.zoom
				const going = $.model.resizing?.began ?? []
				const began =
					phase === "start" || going[0]?.layer !== selected?.id ? beganWith(found ?? []) : going
				if (selected === undefined || began.length === 0) {
					return $.model
				}
				const pull = { edge, dx: dx / zoom, dy: dy / zoom, centre: centre === true }
				const sizing = { ...pull, keep: keep === true, fine: !whole }
				const [one] = began
				const alone = began.length === 1 ? one : undefined
				const held = cropOf(layers, selected)
				// with ⌘ a picture is cut, and shown cut until it is let go: then it is put in a frame.
				// One in a crop already is sized: the crop is its frame's to change
				const cuts =
					crop === true &&
					alone !== undefined &&
					selected.kind === "image" &&
					cropOf(layers, parentOf(selected)) === undefined
				const sized = cuts
					? cutShown(selected, alone, pull)
					: crop === true && alone !== undefined && held !== undefined
						? recropped(held, alone, pull)
						: alone !== undefined && held !== undefined
							? scaledWith(held, alone, resized(layers, began, sizing))
							: // with ⌘ what is placed in a frame stays where it is on the canvas
								resized(layers, began, { ...sizing, still: crop === true })
				const resizing = { began, sized }
				if (phase !== "end") {
					// the others are told of the selected one; those sized with it they see once kept
					const gesture = { layer: selected.id, styles: sized[0]?.styles ?? {} }
					return $.evolve({
						resizing,
						drag: dragging($.model.drag, Drag.Sizing({ said: gesture })),
					}).run(tell(gesture, $.model.aim))
				}
				const frame = `crop-${minted}`
				const changes = cuts ? cropChanges(selected, alone, pull, frame) : changesOf(sized)
				// a press that moved nothing changes nothing
				return (
					changes.length === 0 || (Math.abs(dx) < 1 && Math.abs(dy) < 1)
						? $.evolve({ resizing: null })
						: edit(changes).evolve({ resizing, ...(cuts ? { selected: frame, made } : {}) })
				)
					.evolve({ drag: released })
					.run(...untold())
			},
			// as the inspector's Fit and Fill do, along the axes the handle pulls
			FittedHandle: ({ edge, fill }) => {
				const sides = pullsOf(edge)
				const axes = [
					...(sides.x === 0 ? [] : ["width" as const]),
					...(sides.y === 0 ? [] : ["height" as const]),
				]
				return sizedTo(axes, fill ? "fill" : "fit").evolve({ resizing: null })
			},
			PickedSizing: ({ axis, as }) => sizedTo([axis], as),
			PickedBorderSide: ({ side }) =>
				selected === undefined ? $.model : $.evolve({ borderSide: { layer: selected.id, side } }),
			ToggledEachSide: ({ label }) => {
				const open = $.model.eachSide ?? []
				return $.evolve({
					eachSide: open.includes(label) ? open.filter((each) => each !== label) : [...open, label],
				})
			},
			ToggledVersions: ({ open }) => $.evolve({ versionsOpen: open }),
			TypedFind: ({ text }) => $.evolve({ find: text }),
			SteppedRow: ({ layer, shift }) => pick(layer, shift).evolve({ stepped: layer }),
			TogglePicker: ({ prop }) =>
				$.evolve({ picking: prop, tint: null, recolor: null, drag: released }).run(...untold()),
			Recolored: ({ from, to, live }) => {
				if (selected === undefined) {
					return $.model
				}
				const tokens = tokensOf(readCanvas($.queries))
				const recolor = { from, to: to.trim() }
				if (!isColor(recolor.to, tokens)) {
					return $.evolve({ error: REFUSED.get("BadStyle") ?? null, recolor: null })
				}
				const next = {
					recolor,
					tint: null,
					// the row open stays open as its color changes
					picking: isPickingUsed($.model.picking) ? pickingOf(from) : $.model.picking,
				}
				const changes = live
					? []
					: recolorChanges(pickedWithin(layers, [selected.id, ...alsoOf($.model)]), recolor, tokens)
				return changes.length === 0 ? $.evolve(next) : edit(changes).evolve(next)
			},
			Tinted: ({ props, value, live }) => {
				if (selected === undefined) {
					return $.model
				}
				// on the words picked, each color is drawn on them as the picker moves
				const typing = typedNow()
				if (
					typing !== null &&
					typing.part !== null &&
					typing.layer.id === selected.id &&
					props.every((prop) => RUN_PROPS.has(prop))
				) {
					return edit(
						props.map((prop) => ({ _tag: "SetStyle" as const, layer: selected.id, prop, value })),
					)
				}
				const was = shared(selected, props)
				const tint = { layer: selected.id, props, value, was }
				// scrubbed with Keep proportions on, the other side goes with it, drawn as it goes
				const along = alongside(props, value)
				const alongStyles = along === undefined ? {} : { [along.prop]: along.value }
				if (live && value !== was) {
					const gesture = {
						layer: selected.id,
						styles: { ...Object.fromEntries(props.map((prop) => [prop, value])), ...alongStyles },
					}
					return $.evolve({
						tint,
						recolor: null,
						drag: dragging($.model.drag, Drag.Tinting({ said: gesture })),
					}).run(tell(gesture, $.model.aim))
				}
				return (
					value === was
						? $.evolve({ tint })
						: edit([
								...props.map((prop) => ({
									_tag: "SetStyle" as const,
									layer: selected.id,
									prop,
									value,
								})),
								...(along === undefined
									? []
									: [
											{
												_tag: "SetStyle" as const,
												layer: selected.id,
												prop: along.prop,
												value: along.value,
											},
										]),
							]).evolve({ tint })
				)
					.evolve({ drag: released })
					.run(...untold())
			},
			Shaded: ({ content, live }) => {
				if (selected === undefined || selected.kind !== "shader") {
					return $.model
				}
				const written = { layer: selected.id, content, was: selected.content }
				return live || content === selected.content
					? $.evolve({ written })
					: edit([
							{ _tag: "SetLayer", layer: selected.id, slot: "content", value: content },
						]).evolve({ written })
			},
			// a text drawn straight in an instance's component is typed as the instance's own words
			OpenedPath: ({ layer }) => openPoints(layer),
			// a corner made smooth or a smooth point a corner, and written at once
			PointTurned: ({ index }) => {
				const editing = pointsOf($.model.mode)
				const layer = layers.find((each) => each.id === editing?.layer)
				const point =
					editing === null ? undefined : turnedPoint(editing.points, editing.closed, index)
				return editing === null || layer === undefined || point === undefined
					? $.model
					: writePoints(
							{
								...editing,
								points: editing.points.map((each, at) => (at === index ? point : each)),
								current: index,
							},
							layer,
						)
			},
			HandlePressed: ({ side }) => {
				const editing = pointsOf($.model.mode)
				const index = editing?.current ?? null
				const from = index === null ? undefined : editing?.points[index]
				return editing === null || index === null || from === undefined
					? $.model
					: $.evolve({
							mode: Mode.Editing({ points: { ...editing, held: { index, from, side } } }),
						})
			},
			PointPressed: ({ index }) => {
				const editing = pointsOf($.model.mode)
				const from = editing?.points[index]
				return editing === null || from === undefined
					? $.model
					: $.evolve({
							mode: Mode.Editing({
								points: { ...editing, held: { index, from }, current: index },
							}),
						})
			},
			// a point more, where the path comes nearest the press: carried until let go, then written
			PointAdded: ({ x, y }) => {
				const editing = pointsOf($.model.mode)
				const layer = layers.find((each) => each.id === editing?.layer)
				const read = layer === undefined ? undefined : pathIn(layer.content)
				const { box, lie } = $.model
				const at =
					read === undefined || box === null || lie === null
						? undefined
						: inDrawing(lie, box, read.box, x, y)
				const more =
					editing === null || at === undefined
						? undefined
						: withPoint(editing.points, editing.closed, at)
				const from = more?.points[more.index]
				return editing === null || more === undefined || from === undefined
					? $.model
					: $.evolve({
							mode: Mode.Editing({
								points: {
									...editing,
									points: [...more.points],
									held: { index: more.index, from },
									current: more.index,
								},
							}),
						})
			},
			// the point last pressed, taken away and written; a path keeps enough points to be one
			PointDeleted: () => {
				const editing = pointsOf($.model.mode)
				const layer = layers.find((each) => each.id === editing?.layer)
				const fewer =
					editing === null || editing.current === null
						? undefined
						: withoutPoint(editing.points, editing.closed, editing.current)
				return editing === null || layer === undefined || fewer === undefined
					? $.model
					: writePoints({ ...editing, points: [...fewer], current: null }, layer)
			},
			// carried in the drawing's own units: the stage's pixels over how big it is drawn
			PointDragged: ({ dx, dy, shift, alt }) => {
				const editing = pointsOf($.model.mode)
				const layer = layers.find((each) => each.id === editing?.layer)
				const read = layer === undefined ? undefined : pathIn(layer.content)
				const lie = $.model.lie
				if (
					editing === null ||
					editing.held === null ||
					read === undefined ||
					lie === null ||
					lie.width === 0 ||
					lie.height === 0
				) {
					return $.model
				}
				const { index, from, side } = editing.held
				// along the drawing's own sides, however it or its frames are turned
				const by = along(lie, dx, dy)
				const go = {
					x: (by.dx * read.box.width) / lie.width,
					y: (by.dy * read.box.height) / lie.height,
				}
				const reach = side === undefined ? go : reachOf(from, side)
				const to = { x: reach.x + go.x, y: reach.y + go.y }
				const point =
					side === undefined
						? halved({ ...from, x: from.x + go.x, y: from.y + go.y }, whole, {
								x: read.box.x,
								y: read.box.y,
								across: lie.width / read.box.width / $.model.camera.zoom,
								down: lie.height / read.box.height / $.model.camera.zoom,
							})
						: pulled(from, side, shift === true ? squared(to) : to, alt === true)
				return $.evolve({
					mode: Mode.Editing({
						points: {
							...editing,
							points: editing.points.map((each, at) => (at === index ? point : each)),
						},
					}),
				})
			},
			// written once, when let go: the path, and the drawing fit around it in the same place
			PointReleased: () => {
				const editing = pointsOf($.model.mode)
				const layer = layers.find((each) => each.id === editing?.layer)
				return editing === null || layer === undefined ? $.model : writePoints(editing, layer)
			},
			PointsDone: () => $.evolve({ mode: pointsClosed }).run(backToCanvas()),
			OpenedText: ({ layer, at }) => openText(layer, at),
			ClosedText: ({ layer, content, runs }) => {
				if (layer !== ownerOf(layer)) {
					const instance = layers.find((each) => each.id === ownerOf(layer))
					const text = layers.find((each) => each.id === keptPart(layer))
					return content === null || instance === undefined || text === undefined
						? $.evolve({ mode: (mode) => typed(mode, layer) })
						: edit(worded(instance, text, content)).evolve({
								mode: (mode) => typed(mode, layer),
							})
				}
				// one still on its way is changed as if read: SEEN, words typed and ended by Escape
				// before the board answered the add were dropped
				const text = withComing(layers, $.model.coming ?? []).find((each) => each.id === layer)
				// its words all taken out: a text with none is a layer nobody can see or pick on the
				// canvas, so it goes, as a delete takes it; undo brings it back with its words
				if (content !== null && text !== undefined && content.trim() === "") {
					return edit([{ _tag: "SetLayer", layer, slot: "deleted", value: "1" }]).evolve({
						mode: (mode) => typed(mode, layer),
						held: "",
						selected: (selected) => (selected === layer ? null : selected),
					})
				}
				// the words the board holds, or will once a pause's are kept: those are not sent again
				const ahead = text === undefined ? undefined : writtenBy($.model.written ?? null)(text)
				return content === null ||
					text === undefined ||
					(content === ahead?.content && sameRuns(runs, ahead.runs))
					? $.evolve({ mode: (mode) => typed(mode, layer), held: "" })
					: edit(wordsTypedIn(text, { content, runs })).evolve({
							mode: (mode) => typed(mode, layer),
							held: "",
							written: { layer, content, runs, was: text.content, wasRuns: text.runs },
						})
			},
			TypedText: ({ layer, content, runs }) =>
				$.evolve({ mode: (mode) => wordsTyped(mode, layer, content, runs) }),
			PickedPart: ({ layer, from, to }) =>
				$.evolve({ mode: (mode) => partPicked(mode, layer, { from, to }) }),
			MarkedPart: ({ mark: how }) => mark(how),
			// the words typing paused on are kept as closing keeps them, and the text stays open. Each
			// kept is a step of its own for ⌘Z. None goes for a text emptied: closed so, it is taken away
			TypingPaused: ({ layer, words, runs }) => {
				const mode = $.model.mode
				if (
					mode._tag !== "Typing" ||
					mode.layer !== layer ||
					mode.words !== words ||
					!sameRuns(mode.runs, runs)
				) {
					return $.model
				}
				const planned = withComing(layers, $.model.coming ?? [])
				// what the text is drawn with now: it goes on drawing that, as the board's words change
				const ahead = drawn(planned.map(writtenBy($.model.written ?? null))).find(
					(each) => each.id === layer,
				)
				const kept = wordsKept(mode, layer, ahead)
				const text = planned.find((each) => each.id === keptPart(layer))
				const instance = planned.find((each) => each.id === ownerOf(layer))
				if (
					text === undefined ||
					instance === undefined ||
					words.trim() === "" ||
					(words === ahead?.content && sameRuns(runs, ahead.runs))
				) {
					return $.evolve({ mode: kept })
				}
				if (layer !== ownerOf(layer)) {
					const changes = worded(instance, text, words)
					return changes.length === 0
						? $.evolve({ mode: kept })
						: edit(changes).evolve({ mode: kept })
				}
				return edit(wordsTypedIn(text, { content: words, runs })).evolve({
					mode: kept,
					written: { layer, content: words, runs, was: text.content, wasRuns: text.runs },
				})
			},
			ScrolledWheel: (wheel) => $.evolve({ camera: scrolled($.model.camera, wheel) }),
			Pinched: (pinch) => $.evolve({ camera: pinched($.model.camera, pinch) }),
			ZoomedAt: ({ x, y, out }) =>
				$.evolve({
					camera: zoomAt($.model.camera, { x, y }, stepZoom($.model.camera.zoom, out ? -1 : 1)),
				}),
			ClickedZoom: ({ direction }) => zoom(direction),
			// the zoom's menu does what its keys do; 50% and 200% are levels about the same point as the steps
			PickedZoom: ({ value }) => {
				// SEEN: after a pick the keys stayed with the menu's button, so Mod+0 and the others
				// did nothing until the canvas was pressed: a pick hands the keys back to the canvas
				switch (value) {
					case "in":
						return zoom(1).run(backToCanvas())
					case "out":
						return zoom(-1).run(backToCanvas())
					case "fit":
						return fit(true).run(backToCanvas())
					case "selection":
						return fit(false).run(backToCanvas())
					// 100% is what Mod+0 does: the design at its own size, where you are
					case "1":
						return zoom(0).run(backToCanvas())
				}
				const level = Number(value)
				return (Number.isFinite(level) && level > 0 ? zoomTo(level) : $.evolve({})).run(
					backToCanvas(),
				)
			},
			// as the toolbar offers them: a frame on a page; a text, rectangle or ellipse in a frame
			// a tool's letter adds its layer wherever there is a page: into a frame, or in one of its own
			PressedTool: ({ kind }) =>
				readFile($.queries)?.archived === true || $.model.mode._tag === "Typing"
					? $.model
					: take(kind),
			PressedStageKey: (pressed) => {
				// Escape stops following first, and leaves what is picked as it is
				if (pressed.key === "Escape" && follows() !== null) {
					return $.evolve({ following: null })
				}
				// Escape puts the tool in hand down
				if (pressed.key === "Escape" && disarmed($.model.mode) !== $.model.mode) {
					// a place picked to comment on is let go first, then the tool
					return commentingAt($.model.mode) === null
						? $.evolve({ mode: disarmed, marquee: null })
						: $.evolve({ mode: placeLeft })
				}
				// while a drawing's points are open their sheet answers the keys: Backspace there
				// takes a point away, and must not take the layer with it; while a text is open for
				// writing the keys are its words, and none acts on the canvas
				if ($.model.mode._tag === "Editing" || $.model.mode._tag === "Typing") {
					return $.model
				}
				const action = askedBy(pressed, $.model.digits === true)
				switch (action) {
					case "addFlex":
						return flexed()
					case "removeFlex":
						return unflexed()
					case "wrap":
						return wrap(false)
					case "toggleComponent":
						return toggleComponent()
					case "ungroup": {
						const changes =
							selected === undefined
								? []
								: [
										...ungrouped(layers, selected.id),
										...keptPlaces(
											selected,
											arranged(layers, selected.page ?? undefined).inside(selected.id),
											$.model.spots,
											$.model.within?.frame === selected.id ? $.model.within.spots : [],
										),
									]
						return changes.length === 0 ? $.model : edit(changes).evolve({ selected: null })
					}
					// a layer's look, copied and put on the layers picked: its styles, not its words
					case "copyStyles":
						return selected === undefined
							? $.model
							: $.evolve({ copiedStyles: { ...selected.styles } })
					case "pasteStyles":
						return pasteStyles()
					case "copyReact":
						return copyCode("react")
					case "copyTailwind":
						return copyCode("tailwind")
					case "copyPng":
						return copyPng()
					case "copyLink":
						return copyLinkTo("layer")
					// the inspector shows, and its Export button has the keys: Enter saves
					case "toExport":
						return selected === undefined
							? $.model
							: $.evolve({ side: Side.Inspector(), panels: "shown" }).run(
									HtmlCommand.focus(ExportRef, () => Component.noop),
								)
					case "align": {
						const how = ALIGN_KEYS.find(
							([letter]) => pressed.code === `Key${letter.toUpperCase()}`,
						)?.[1]
						return how === undefined ? $.model : alignTo(how)
					}
					case "textStyle": {
						const text = textKeyOf(pressed)
						return selected === undefined || text === undefined
							? $.model
							: edit(
									[selected.id, ...alsoOf($.model)].flatMap((id) => {
										const layer = layers.find((each) => each.id === id)
										if (layer === undefined) {
											return []
										}
										const value = textStyled(
											text,
											layer.styles[text.prop],
											id === selected.id ? $.model.computed[text.prop] : undefined,
										)
										return value === undefined
											? []
											: [{ _tag: "SetStyle" as const, layer: id, prop: text.prop, value }]
									}),
								)
					}
					// a digit is the picked layers' opacity in tenths; 0 is all of it, no opacity kept
					case "opacity": {
						const digit = Number(pressed.code.slice("Digit".length))
						return selected === undefined
							? $.model
							: edit(
									[selected.id, ...alsoOf($.model)].map((layer) => ({
										_tag: "SetStyle" as const,
										layer,
										prop: "opacity",
										value: digit === 0 ? null : `0.${digit}`,
									})),
								)
					}
					case "sizeToFit":
						return sizedTo(["width", "height"], "fit")
					case "sizeToFill":
						return sizedTo(["width", "height"], "fill")
					case "toggleClip": {
						const on = selected !== undefined && clips(selected.styles)
						const changes = restyledAll((layer) =>
							layer.kind === "frame" && !layer.locked
								? [
										["overflow-x", on ? "" : "hidden"],
										["overflow-y", on ? "" : "hidden"],
									]
								: [],
						)
						return changes.length === 0 || readFile($.queries)?.archived === true
							? $.model
							: edit(changes)
					}
					case "toggleAbsolute":
						return toggleAbsolute()
					case "toggleHidden":
					case "toggleLocked": {
						const slot = pressed.code === "KeyH" ? "hidden" : "locked"
						return selected === undefined
							? $.model
							: edit([
									{ _tag: "SetLayer", layer: selected.id, slot, value: selected[slot] ? "" : "1" },
								])
					}
					// every layer of the page is let go of, the ones inside frames too
					case "unlockAll": {
						const locked = lockedOn(layers, shownPage()?.id)
						return locked.length === 0 || readFile($.queries)?.archived === true
							? $.model
							: atOnce(
									locked.map((layer) => ({
										_tag: "SetLayer" as const,
										layer,
										slot: "locked" as const,
										value: "",
									})),
								)
					}
					case "forward":
						return order(1)
					case "toFront":
						return order(1, true)
					case "toBack":
						return order(-1, true)
					case "pasteOnTop":
						return askClipboard("onTop")
					case "pasteInstead":
						return selected === undefined ? $.model : askClipboard("instead")
					case "swapLook": {
						const changes = [...new Set([selected?.id, ...alsoOf($.model)])].flatMap((id) => {
							const layer = layers.find((each) => each.id === id)
							return layer === undefined || layer.kind !== "vector" || layer.locked
								? []
								: [
										{
											_tag: "SetLayer" as const,
											layer: layer.id,
											slot: "content" as const,
											value: lookSwapped(layer.content),
										},
									]
						})
						return selected === undefined ||
							changes.length === 0 ||
							readFile($.queries)?.archived === true
							? $.model
							: edit(changes)
					}
					case "back":
						return order(-1)
					case "delete":
						return removePicked()
					case "deselect":
						return $.evolve({ selected: null })
					// the selected one stays the one the inspector shows; the rest are picked beside it
					case "selectAll": {
						const all = allBeside(layers, selected, shownPage()?.id)
						return pickAll(selected === undefined ? all : [selected.id, ...all])
					}
					// what is placed by offsets is moved a pixel, or further with shift
					case "nudgeLeft":
					case "nudgeRight":
					case "nudgeUp":
					case "nudgeDown": {
						const step = pressed.shift ? farNudge : 1
						const by =
							action === "nudgeLeft"
								? { x: -step, y: 0 }
								: action === "nudgeRight"
									? { x: step, y: 0 }
									: action === "nudgeUp"
										? { x: 0, y: -step }
										: { x: 0, y: step }
						// nothing to move: the view moves instead
						if (selected === undefined) {
							return $.evolve({ camera: lookedOn($.model.camera, by, pressed.shift) })
						}
						const changes =
							readFile($.queries)?.archived === true
								? []
								: [
										...nudged(pickedLayers(), by),
										// one in its frame's flow goes a place earlier or later in it
										...steppedIn(by.x + by.y < 0 ? -1 : 1),
									]
						return changes.length === 0 ? $.model : edit(changes)
					}
					case "narrower":
					case "wider":
					case "shorter":
					case "taller": {
						const by =
							(action === "wider" || action === "taller" ? 1 : -1) * (pressed.shift ? farNudge : 1)
						const axis = action === "wider" || action === "narrower" ? "width" : "height"
						const changes =
							readFile($.queries)?.archived === true
								? []
								: changesOf(resizedBy(layers, pickedSizes(), axis, by))
						return changes.length === 0 ? $.model : edit(changes).evolve({ resizing: null })
					}
					case "foldAll":
						return fold(allFolded(folds, layers))
					case "rename":
						return selected === undefined || readFile($.queries)?.archived === true
							? $.model
							: fold(openedTo(folds, layers, selected.id)).evolve({
									renaming: selected.id,
									// its name is typed over in the list
									panels: "shown",
								})
					case "showDesign":
						return $.evolve({ sideTab: "design" })
					case "showTheme":
						return $.evolve({ sideTab: "theme" })
					case "togglePixelGrid":
						return togglePixels("grid")
					case "togglePixelSnap":
						return togglePixels("snap")
					case "togglePins":
						return $.evolve({ pinsHidden: $.model.pinsHidden !== true })
					case "toggleGuides":
						return $.evolve({ guidesHidden: $.model.guidesHidden !== true })
					case "toggleRulers":
						return $.evolve({ rulers: $.model.rulers !== true })
					case "togglePointers":
						return $.evolve({ pointersHidden: $.model.pointersHidden !== true })
					case "zoomIn":
						return zoom(1)
					case "zoomOut":
						return zoom(-1)
					case "zoomReset":
						return zoom(0)
					case "fitAll":
						return fit(true)
					case "fitSelected":
						return fit(false)
					case "selectOthers":
						return pickAll(
							others(
								layers,
								selected,
								selected === undefined ? [] : [selected.id, ...alsoOf($.model)],
								shownPage()?.id,
							),
						)
					// a text is written in and a drawing's points moved; a frame, or several, is gone into
					case "goIn": {
						const picked = [$.model.selected, ...alsoOf($.model)].flatMap(
							(id) => layers.find((each) => each.id === id) ?? [],
						)
						const [one] = picked
						return one !== undefined && picked.length === 1 && one.kind !== "frame"
							? one.kind === "text"
								? openText(one.id)
								: openPoints(one.id)
							: pickAll(within(layers, picked))
					}
					case "goOut":
						return pick(selected?.parent ?? null, false)
					case "nextBeside":
					case "previousBeside": {
						const next =
							selected === undefined
								? undefined
								: beside(layers, selected, action === "nextBeside" ? 1 : -1)
						return next === undefined ? $.model : pick(next, false)
					}
					case "nextFrame":
					case "previousFrame": {
						const next = nextFrame(
							layers,
							selected,
							shownPage()?.id,
							action === "nextFrame" ? 1 : -1,
						)
						return next === undefined ? $.model : pick(next, false).evolve({ seeking: next })
					}
					// past the last page there is none: the canvas stays where it is
					case "nextPage":
					case "previousPage": {
						const pages = [...(canvas?.pages ?? [])].sort(byPlace)
						const at = pages.findIndex((each) => each.id === shownPage()?.id)
						const next = pages[at + (action === "nextPage" ? 1 : -1)]
						return at === -1 || next === undefined ? $.model : showPage(next.id)
					}
					// the tools' letters are the page's (PressedTool), answered wherever focus is
					case "addFrame":
					case "addText":
					case "addBox":
					case "addEllipse":
					case "addShader":
						return $.model
					case undefined:
						return $.model
				}
			},
			// a mix of weights goes bold together; only when every text is bold do they go regular
			PressedBold: () => {
				if ((typedNow()?.part ?? null) !== null) {
					return mark("bold")
				}
				const texts = textsPicked($.model, layers)
				const weights = texts.map((text) =>
					boldToggled(
						text.styles["font-weight"],
						text.id === $.model.selected ? $.model.computed["font-weight"] : undefined,
					),
				)
				const value = weights.find((each) => each === "700") ?? "400"
				return texts.length === 0
					? $.model
					: edit(
							texts.map(({ id }) => ({
								_tag: "SetStyle" as const,
								layer: id,
								prop: "font-weight",
								value,
							})),
						)
			},
			MovedInto: ({ frame }) => {
				if (selected === undefined || frame === selected.parent) {
					return $.model
				}
				const { inside } = arranged(layers, selected.page ?? undefined)
				return edit([
					{
						_tag: "MoveLayer",
						layer: selected.id,
						home: { parent: frame },
						place: placeBetween(inside(frame).at(-1)?.place ?? "", null),
					},
				])
			},
			// the page before it is shown next; undone like any other edit
			RemovedPage: ({ page }) => {
				const pages = canvas?.pages ?? []
				return pages.length < 2 ||
					!pages.some((each) => each.id === page) ||
					readFile($.queries)?.archived === true
					? $.model
					: edit([{ _tag: "SetPage", page, slot: "deleted", value: "1" }]).evolve(
							shownPage()?.id === page ? { page: pageBeside(pages, page), selected: null } : {},
						)
			},
			RenamingPage: ({ page }) =>
				readFile($.queries)?.archived === true ? $.model : $.evolve({ renamingPage: page }),
			MovedPage: ({ page, over, side }) => {
				const move = pageMoved(canvas?.pages ?? [], page, over, side)
				return move === undefined || readFile($.queries)?.archived === true ? $.model : edit([move])
			},
			// the copy is shown once the canvas read holds it
			DuplicatedPage: ({ page: id }) => {
				const pages = canvas?.pages ?? []
				const page = pages.find((each) => each.id === id)
				if (page === undefined || readFile($.queries)?.archived === true) {
					return $.model
				}
				const copy = pageCopied(pages, layers, page, minted)
				// one edit, so one undo takes it back: no more than one may hold
				if (copy.changes.length > CANVAS_OPS) {
					return $.evolve({ error: "This page has too much on it to copy at once." })
				}
				return $.evolve({ error: null, steps: cleared, made }).run(
					EditCanvas.make({ id: $.props.id, changes: [...copy.changes] }).pipe(
						Command.match({
							onSuccess: (outcomes) =>
								DesignPageMessage.AddedPage(
									outcomes[0] === "applied"
										? { page: copy.page, reason: null }
										: { page: null, reason: "The page could not be copied." },
								),
							onFailure: (failure) =>
								DesignPageMessage.AddedPage({ page: null, reason: failureText(failure) }),
						}),
						Command.afterRefetch(READ_BACK),
					),
				)
			},
			SetToken: ({ name, value }) =>
				canvas === undefined || readFile($.queries)?.archived === true
					? $.model
					: value === null
						? atOnce(tokenDeleted(canvas, name))
						: edit([{ _tag: "SetToken", token: name, value }]),
			// named after those of its kind, to be changed in place
			AddedToken: ({ kind }) =>
				readFile($.queries)?.archived === true ? $.model : naming(tokenAdded(taken(), kind)),
			CopiedToken: ({ name }) =>
				readFile($.queries)?.archived === true
					? $.model
					: naming(tokenCopied(tokensOf(canvas), name, taken())),
			DescribingToken: ({ name }) =>
				name === null
					? $.evolve({ describing: null })
					: $.evolve({ describing: name }).run(
							HtmlCommand.focus(ThemeWordsRef, () => Component.noop),
						),
			DescribedToken: ({ name, words }) => {
				const token = tokensOf(canvas).find((each) => each.name === name)
				const description = describedAs(words)
				return token === undefined ||
					readFile($.queries)?.archived === true ||
					description === (token.description ?? "")
					? $.evolve({ describing: null })
					: edit([{ _tag: "SetToken", token: name, value: token.value, description }]).evolve({
							describing: null,
						})
			},
			CopiedTheme: () =>
				$.run(
					CopyText.make({
						text: themeCss(tokensOf(canvas), textStylesOf(canvas)),
						title: "Copied the theme as CSS",
					}),
				),
			PressedPasteTheme: () =>
				$.run(ReadWords.make().pipe(Command.map((css) => DesignPageMessage.PastedTheme({ css })))),
			PastedTheme: ({ css }) => {
				if (css === null) {
					return said("Couldn't paste: the browser didn't allow the clipboard.")
				}
				if (readFile($.queries)?.archived === true) {
					return $.model
				}
				const { tokens, styles, skipped } = readTheme(css)
				if (tokens.length + styles.length === 0) {
					return said("The clipboard holds no theme: copy CSS with an @theme block, or its lines.")
				}
				const named = themePasted(tokensOf(canvas), tokens)
				const typed = textStylesPasted(textStylesOf(canvas), styles)
				const changes = [...named, ...typed]
				const counted = [
					...(named.length === 0
						? []
						: [`${named.length} ${named.length === 1 ? "token" : "tokens"}`]),
					...(typed.length === 0
						? []
						: [`${typed.length} text ${typed.length === 1 ? "style" : "styles"}`]),
				].join(" and ")
				const left =
					skipped === 0
						? ""
						: ` ${skipped} left out: the theme can't hold ${skipped === 1 ? "it" : "them"}.`
				const title = `${
					changes.length === 0 ? "That theme is here already." : `Pasted ${counted}.`
				}${left}`
				if (changes.length > CANVAS_OPS) {
					return said("That is too much to paste at once.")
				}
				return (changes.length === 0 ? $.evolve({}) : edit(changes)).send(
					ToastProvider,
					showToast({ id: "design:theme", title }),
				)
			},
			NamedColor: ({ color }) => {
				if (selected === undefined) {
					return $.model
				}
				const tokens = tokensOf(canvas)
				const from = keyOf(color, tokens)
				if (from === undefined) {
					return $.model
				}
				const token = nextToken(taken(), "color")
				const typing = typedNow()
				// with words picked inside a text, those words alone name it
				if (typing !== null && typing.part !== null && typing.layer.id === selected.id) {
					const on = Object.entries(shownAs(typing.layer, typing).layer.styles).flatMap(
						([prop, value]) =>
							RUN_PROPS.has(prop) && keyOf(value, tokens) === from
								? [
										{
											_tag: "SetStyle" as const,
											layer: selected.id,
											prop,
											value: `var(--${token})`,
										},
									]
								: [],
					)
					if (on.length > 0) {
						return naming([{ _tag: "SetToken", token, value: color }, ...on])
					}
				}
				const changes: ReadonlyArray<Change> = [
					{ _tag: "SetToken", token, value: color },
					...recolorChanges(
						pickedWithin(layers, [selected.id, ...alsoOf($.model)]),
						{ from, to: `var(--${token})` },
						tokens,
					),
				]
				return changes.length > CANVAS_OPS ? said(TOO_MANY) : naming(changes)
			},
			RenamedToken: ({ from, to: written }) => {
				// as it may be copied from a style sheet
				const name = written.trim().replace(/^--/u, "")
				if (name === from || canvas === undefined || readFile($.queries)?.archived === true) {
					return $.model
				}
				if (!TOKEN_NAME.test(name)) {
					return said(
						"A token's name is small letters, digits and hyphens, starting with a letter.",
					)
				}
				return tokensOf(canvas).some((each) => each.name === name)
					? said(`There is a token named ${name} already.`)
					: atOnce(tokenRenamed(canvas, from, name))
			},
			PickedSideTab: ({ tab }) => $.evolve({ sideTab: tab }),
			SearchedTheme: ({ query }) => $.evolve({ themeQuery: query }),
			PressedFindTheme: () =>
				$.evolve({ panels: "shown" }).run(HtmlCommand.focus(ThemeSearchRef, () => Component.noop)),
			UsedTextStyle: ({ style }) =>
				selected === undefined || style === (selected.textStyle ?? "")
					? $.model
					: edit([{ _tag: "SetLayer", layer: selected.id, slot: "textStyle", value: style }]),
			SetTextStyle: ({ name, value }) =>
				readFile($.queries)?.archived === true
					? $.model
					: edit([{ _tag: "SetTextStyle", style: name, value }]),
			// plain type, named after the styles there, to be changed in place
			AddedTextStyle: () =>
				readFile($.queries)?.archived === true
					? $.model
					: naming([
							{
								_tag: "SetTextStyle",
								style: nextToken([...textStylesOf(canvas), ...given()], "text"),
								value: PLAIN_TYPE,
							},
						]),
			// the selected text's type becomes a style, and the text uses it
			MadeTextStyle: () => {
				if (selected === undefined || selected.kind !== "text") {
					return $.model
				}
				const style = nextToken([...textStylesOf(canvas), ...given()], "text")
				return naming([
					{ _tag: "SetTextStyle", style, value: typeOf(selected.styles) },
					{ _tag: "SetLayer", layer: selected.id, slot: "textStyle", value: style },
				])
			},
			// the frames of the page shown, one at a time, from the selected one's or the first
			ClickedPresent: () => {
				const shown = shownPage()
				const { tops } = arranged(layers, shown?.id)
				if (tops.length === 0) {
					return $.model
				}
				const top = selected === undefined ? undefined : topOf(layers, selected)
				const at = tops.findIndex((each) => each.id === top?.id)
				return enter(Mode.Presenting({ at: Math.max(0, at), trail: [] }))
			},
			// stepping leaves where links went, and goes on among the page's frames
			SteppedPresent: ({ by }) => {
				const { tops } = arranged(layers, shownPage()?.id)
				const showing = presentingOf($.model.mode)
				return showing === null
					? $.model
					: $.evolve({
							mode: Mode.Presenting({ at: stepped(showing.at, by, tops.length), trail: [] }),
						})
			},
			ClosedPresent: () => $.evolve({ mode: presented }),
			PressedPresentKey: ({ key }) => {
				const showing = presentingOf($.model.mode)
				if (showing === null) {
					return $.model
				}
				// Escape goes back along the links followed before it ends the presentation
				if (key === "Escape" && showing.trail.length > 0) {
					return $.evolve({
						mode: Mode.Presenting({ at: showing.at, trail: showing.trail.slice(0, -1) }),
					})
				}
				const { tops } = arranged(layers, shownPage()?.id)
				const next = presentKey(showing.at, key, tops.length)
				return next === undefined
					? $.model
					: $.evolve({
							mode:
								next === null ? Mode.Idle() : Mode.Presenting({ at: next, trail: showing.trail }),
						})
			},
			Linked: ({ frame }) =>
				selected === undefined || frame === (selected.link ?? "")
					? $.model
					: edit([{ _tag: "SetLayer", layer: selected.id, slot: "link", value: frame }]),
			// a linked layer pressed: its frame is shown, on whichever page it is
			FollowedLink: ({ frame }) =>
				$.model.mode._tag !== "Presenting" || linkTarget(layers, frame) === undefined
					? $.model
					: $.evolve({
							mode: Mode.Presenting({
								at: $.model.mode.at,
								trail: [...$.model.mode.trail, frame],
							}),
						}),
			NamedPage: ({ page: id, name }) => {
				const page = canvas?.pages.find((each) => each.id === id)
				const named = name.trim()
				return page === undefined || named === "" || named === page.name
					? $.model
					: edit([{ _tag: "SetPage", page: id, slot: "name", value: named }])
			},
			PaintedPage: ({ page: id, value }) => {
				const page = canvas?.pages.find((each) => each.id === id)
				const painted = value.trim()
				return page === undefined || painted === (page.background ?? "")
					? $.model
					: edit([{ _tag: "SetPage", page: id, slot: "background", value: painted }])
			},
			// heard too as Escape takes the field away: given up by then, it names nothing
			RenamedPage: ({ page: id, name }) => {
				const named = name.trim()
				const was = canvas?.pages.find((each) => each.id === id)?.name
				return $.model.renamingPage !== id
					? $.model
					: named === "" || named === was
						? $.evolve({ renamingPage: null })
						: edit([{ _tag: "SetPage", page: id, slot: "name", value: named }]).evolve({
								renamingPage: null,
							})
			},
			ClickedVersion: ({ mark }) =>
				$.evolve({
					error: null,
					selected: null,
					picking: null,
					tint: null,
					recolor: null,
					mode: (mode) => (mode._tag === "Typing" ? Mode.Idle() : mode),
					steps: cleared,
					coming: [],
				}).run(
					RestoreCanvas.make({ id: $.props.id, mark }).pipe(
						Command.match({
							onSuccess: () => DesignPageMessage.Edited({ reason: null }),
							onFailure: (failure) => DesignPageMessage.Edited({ reason: failureText(failure) }),
						}),
					),
				),
			ClickedAddPage: () => {
				const pages = [...(canvas?.pages ?? [])].sort(byPlace)
				return $.evolve({ error: null, steps: cleared }).run(
					AddPage.make({
						id: $.props.id,
						name: `Page ${pages.length + 1}`,
						place: placeBetween(pages.at(-1)?.place ?? "", null),
					}).pipe(
						Command.match({
							onSuccess: (done) =>
								DesignPageMessage.AddedPage(
									done.outcome === "applied"
										? { page: done.page, reason: null }
										: { page: null, reason: "The page could not be added." },
								),
							onFailure: (failure) =>
								DesignPageMessage.AddedPage({ page: null, reason: failureText(failure) }),
						}),
						// gone to once the canvas read holds it: before that the page shown is another
						Command.afterRefetch(READ_BACK),
					),
				)
			},
			AddedPage: ({ page, reason }) =>
				page === null
					? $.evolve({ error: reason })
					: $.evolve({ page, selected: null, camera: FIRST_VIEW, error: null }),
			ClickedAdd: ({ kind }) => take(kind),
			HintSaid: () => $.evolve(hintRested($.model.stacking)),
			ReadPreset: ({ name }) => $.evolve({ preset: name }),
			// made beside what is there, and the tool is put down; a click makes this size from then on
			PickedPreset: ({ name }) => {
				const preset = presetNamed(name)
				const { view, camera } = $.model
				const free = besideAll(view?.all ?? null, camera)
				const left =
					free?.x ??
					(view === null
						? undefined
						: Math.round(camera.x + view.width / camera.zoom / 2 - preset.width / 2))
				const top = free?.y ?? (view === null ? undefined : Math.round(camera.y + 48 / camera.zoom))
				return frameOnPage(preset, plainFrame(preset), {
					...(left === undefined ? {} : { left: `${left}px` }),
					...(top === undefined ? {} : { top: `${top}px` }),
				})
					.evolve({ preset: name, mode: Mode.Idle() })
					.run(KeepPreset.make({ name }).pipe(Command.asNoop))
			},
			// the empty page's own offer: a frame at once, in the middle of what is shown
			ClickedAddFirst: () => addLayer("frame", undefined, { mode: Mode.Idle() }),
			ClickedShareLink: ({ value }) => {
				const of = linkToOf(value)
				return of === undefined ? $.model : copyLinkTo(of)
			},
			ClickedCopyLink: () =>
				$.run(
					CopyText.make({
						text: designHref($.props.id),
						here: true,
						title: linkCopied("this design"),
					}),
				),
			Added: ({ layer, reason }) =>
				$.evolve({ error: reason, selected: layer ?? $.model.selected }),
			Named: ({ name }) =>
				selected === undefined || name === selected.name
					? $.model
					: edit([{ _tag: "SetLayer", layer: selected.id, slot: "name", value: name }]),
			Typed: ({ content }) =>
				selected === undefined
					? $.model
					: $.evolve({ typing: { layer: selected.id, words: content } }),
			PressedEyedropper: () =>
				$.model.mode._tag === "Typing"
					? $.model
					: $.run(
							PickScreenColor.make({}).pipe(
								Command.map((picked) => DesignPageMessage.PickedScreenColor({ picked })),
							),
						),
			PickedScreenColor: ({ picked }) => {
				switch (picked._tag) {
					case "PutAway":
						return $.model
					case "Unsupported":
						return $.send(
							ToastProvider,
							showToast({
								id: "eyedropper",
								title: "This browser can't pick a color off the screen",
								variant: "danger",
							}),
						)
					case "Found": {
						const { color } = picked
						if (selected === undefined || readFile($.queries)?.archived === true) {
							return $.run(CopyText.make({ text: color, title: `Copied ${color}` }))
						}
						const ids = new Set([selected.id, ...alsoOf($.model)])
						return edit(
							drawn(layers)
								.filter((layer) => ids.has(layer.id))
								.flatMap((layer) => coloredBy(layer, color)),
						).evolve({ tint: null, recolor: null })
					}
				}
			},
			Wrote: ({ content }) =>
				selected === undefined || content === selected.content
					? $.evolve({ typing: null })
					: edit(wordsTypedIn(selected, reworded(selected, content))).evolve({ typing: null }),
			// The drawing grows by half the stroke's change on every side, and its layer with it,
			// so the stroke isn't cut off and the drawing stays the same size and in the same place.
			Stroked: ({ width }) => {
				const box = selected === undefined ? undefined : viewBoxOf(selected.content)
				if (selected === undefined || selected.kind !== "vector" || box === undefined) {
					return $.model
				}
				const set = withStrokeWidth(selected.content, width)
				const changes = refitted(selected, set.content, {
					x: -set.by,
					y: -set.by,
					width: box.width + 2 * set.by,
					height: box.height + 2 * set.by,
				})
				return changes.length === 0 ? $.model : edit(changes)
			},
			// a style set in the inspector goes on every layer picked, as one edit
			Styled: ({ props, value }) => {
				if (selected === undefined) {
					return $.model
				}
				const picked = [selected.id, ...alsoOf($.model)]
				// over a box's sides, "8 16" is CSS's shorthand: 8 above and below, 16 at the sides
				const values = sidesOf(props, value)
				const along = alongside(props, value)
				return edit([
					...picked.flatMap((layer) =>
						props.map((prop, index) => {
							const each = values[index] ?? ""
							return {
								_tag: "SetStyle" as const,
								layer,
								prop,
								// a number typed alone is what its property measures in: 56 is 56px
								value: each === "" ? null : withUnit(prop, each),
							}
						}),
					),
					// a width or a height typed is the layer's own: it no longer fills its frame that way
					...picked.flatMap((id) => {
						const [axis] = props
						const layer = layers.find((each) => each.id === id)
						return layer === undefined || value === "" || (axis !== "width" && axis !== "height")
							? []
							: [
									...unfilled(layer, parentOf(layer), axis),
									...(withUnit(axis, value).endsWith("px")
										? keptSize(layer, parentOf(layer), axis)
										: looseSize(layer, parentOf(layer), axis)),
								].flatMap(([prop, to]) =>
									(layer.styles[prop] ?? "") === to
										? []
										: [
												{
													_tag: "SetStyle" as const,
													layer: id,
													prop,
													value: to === "" ? null : to,
												},
											],
								)
					}),
					// with Keep proportions on, the other side goes with the one typed, to keep the shape
					...(along === undefined
						? []
						: [
								{
									_tag: "SetStyle" as const,
									layer: selected.id,
									prop: along.prop,
									value: along.value,
								},
							]),
					// a width or a height typed past the layer's own least or most size takes it along,
					// as one dragged does: see draggedSize
					...picked.flatMap((id) => {
						const [prop] = props
						const to = /^(\d+(?:\.\d+)?)px$/u.exec(withUnit(prop ?? "", value))?.[1]
						if (props.length !== 1 || (prop !== "width" && prop !== "height") || to === undefined) {
							return []
						}
						const styles = layers.find((each) => each.id === id)?.styles ?? {}
						const size = Number(to)
						return Object.entries(
							draggedSize(styles, prop === "width" ? size : null, prop === "height" ? size : null),
						).flatMap(([limit, moved]) =>
							limit === prop
								? []
								: [{ _tag: "SetStyle" as const, layer: id, prop: limit, value: moved }],
						)
					}),
					// a border given a width or a color and no style is drawn: solid, as a stroke is
					...(value === ""
						? []
						: picked.flatMap((id) => {
								const styles = layers.find((each) => each.id === id)?.styles ?? {}
								return props.flatMap((prop) => {
									const side = /^border-(top|right|bottom|left)-(?:width|color)$/u.exec(prop)?.[1]
									const style = `border-${side}-style`
									return side === undefined || (styles[style] ?? "") !== ""
										? []
										: [{ _tag: "SetStyle" as const, layer: id, prop: style, value: "solid" }]
								})
							})),
					// a layer placed by its offsets is placed in its frame, which is then their origin
					...(props.includes("position") && value === "absolute" ? anchors(layers, picked) : []),
					// a color dragged before this is drawn while the layer holds what it held before that:
					// set back to exactly that here, the dragged one would be drawn again
				]).evolve({ tint: null, recolor: null })
			},
			// the pointer back in hand: the pen put away, if it was out
			PickedSelect: () =>
				$.model.mode._tag === "Drawing"
					? $.evolve({ mode: penAway })
					: $.evolve({ mode: disarmed, marquee: null }),
			// what was said already shows beside the canvas, and its pins on it, while the tool is in hand
			ToggledComment: () =>
				$.model.mode._tag === "Commenting"
					? $.evolve({ mode: disarmed })
					: $.model.mode._tag === "Typing" || readFile($.queries)?.archived === true
						? $.model
						: enter(Mode.Commenting({ at: null })).evolve({
								side: shown,
								marquee: null,
								pinsHidden: false,
							}),
			CommentedAt: ({ x, y, layer }) => {
				const page = shownPage()
				return page === undefined || $.model.mode._tag !== "Commenting"
					? $.model
					: $.evolve({
							mode: Mode.Commenting({
								at: commentAt(
									{ x, y, layer: layers.find((each) => each.id === layer) },
									page,
									$.model.camera,
								),
							}),
						})
			},
			LeftPlace: () => $.evolve({ mode: placeLeft }),
			// the hand moves nothing but the view, so an archived design has it too
			ToggledPan: () =>
				$.model.mode._tag === "Panning"
					? $.evolve({ mode: disarmed })
					: $.model.mode._tag === "Typing"
						? $.model
						: enter(Mode.Panning()).evolve({ marquee: null }),
			ToggledPen: () =>
				$.model.mode._tag === "Drawing"
					? $.evolve({ mode: penAway })
					: readFile($.queries)?.archived === true
						? $.model
						: enter(Mode.Drawing({ pen: NEW_PEN })),
			PenPressed: ({ x, y, frame, shift, drawings }) => {
				const pen = penOf($.model.mode)
				if (pen === null) {
					return $.model
				}
				const camera = $.model.camera
				const [first] = pen.points
				// a press on the first point closes the path
				if (
					first !== undefined &&
					pen.points.length > 2 &&
					Math.hypot(
						(first.x - camera.x) * camera.zoom - x,
						(first.y - camera.y) * camera.zoom - y,
					) <= CLOSE_REACH
				) {
					return endPen(true).run(backToCanvas())
				}
				// an end of a path already drawn: the pen goes on with that path, from there
				const place = { x: x / camera.zoom + camera.x, y: y / camera.zoom + camera.y }
				const onto =
					first !== undefined || pen.onto !== undefined
						? undefined
						: endUnder(
								place,
								(drawings ?? []).map(({ layer, box, lie }) => ({
									layer,
									box: {
										x: box.x / camera.zoom + camera.x,
										y: box.y / camera.zoom + camera.y,
										width: box.width / camera.zoom,
										height: box.height / camera.zoom,
									},
									lie: {
										width: lie.width / camera.zoom,
										height: lie.height / camera.zoom,
										turn: lie.turn,
									},
								})),
								(id) => layers.find((each) => each.id === id)?.content,
								camera.zoom,
							)
				if (onto !== undefined) {
					return $.evolve({
						error: null,
						mode: Mode.Drawing({
							pen: { ...pen, points: [...onto.points], onto: onto.drawing, held: false },
						}),
					})
				}
				// a path begun where no frame was keeps to a frame of its own
				const into =
					pen.points.length > 0
						? pen.frame
						: frame === null
							? null
							: {
									id: frame.id,
									x: (frame.left + frame.borderLeft * camera.zoom) / camera.zoom + camera.x,
									y: (frame.top + frame.borderTop * camera.zoom) / camera.zoom + camera.y,
								}
				const point = { ...halved(penTo(pen, place, shift === true), whole), hx: 0, hy: 0 }
				return $.evolve({
					error: null,
					mode: Mode.Drawing({
						pen: { ...pen, frame: into, points: [...pen.points, point], held: true },
					}),
				})
			},
			PenDragged: ({ x, y, shift, alt }) => {
				const pen = penOf($.model.mode)
				const last = pen?.points.at(-1)
				if (pen === null || last === undefined || !pen.held) {
					return $.model
				}
				const camera = $.model.camera
				const to = {
					x: x / camera.zoom + camera.x - last.x,
					y: y / camera.zoom + camera.y - last.y,
				}
				const point = pulled(last, "out", shift === true ? squared(to) : to, alt === true)
				return $.evolve({
					mode: Mode.Drawing({ pen: { ...pen, points: [...pen.points.slice(0, -1), point] } }),
				})
			},
			PenReleased: () =>
				$.model.mode._tag === "Drawing"
					? $.evolve({ mode: Mode.Drawing({ pen: { ...$.model.mode.pen, held: false } }) })
					: $.model,
			// with shift the line drawn on to the pointer is the one a press would make
			PenHovered: ({ at, shift }) => {
				const pen = penOf($.model.mode)
				if (pen === null) {
					return $.model
				}
				const { x, y, zoom } = $.model.camera
				const to =
					at === null
						? null
						: penTo(pen, { x: at.x / zoom + x, y: at.y / zoom + y }, shift === true)
				return $.evolve({
					mode: Mode.Drawing({
						pen: {
							...pen,
							at: to === null ? null : { x: (to.x - x) * zoom, y: (to.y - y) * zoom },
						},
					}),
				})
			},
			PenKey: ({ key }) => {
				const pen = penOf($.model.mode)
				if (pen === null) {
					return $.model
				}
				if (key === "Backspace") {
					const points = pen.points.slice(0, -1)
					return $.evolve({
						mode: Mode.Drawing({
							// with none left it is a pen freshly taken up
							pen: points.length === 0 ? { ...NEW_PEN, at: pen.at } : { ...pen, points },
						}),
					})
				}
				// Enter keeps what is drawn; Escape too, and puts the pen away when nothing is
				return pen.points.length > 1
					? endPen(false).run(backToCanvas())
					: key === "Escape"
						? $.evolve({ mode: penAway }).run(backToCanvas())
						: $.model
			},
			// shown as it goes, here and to the others, and kept as one edit once it is let go
			SpacingPulled: ({ pull }) => {
				if (pull._tag === "GaveUp") {
					return $.evolve({ drag: released }).run(...untold())
				}
				if (selected === undefined || selected.locked || readFile($.queries)?.archived === true) {
					return $.model
				}
				const { zoom } = $.model.camera
				const moved = along($.model.lie ?? { turn: 0 }, pull.dx / zoom, pull.dy / zoom)
				const { value, styles: spaced } = spacedTo(selected.styles, pull.spacing, {
					...moved,
					alt: pull.alt,
					shift: pull.shift,
					zoom,
				})
				const said = { layer: selected.id, styles: spaced }
				if (pull.phase !== "end") {
					return $.evolve({
						drag: dragging($.model.drag, Drag.Spacing({ spacing: pull.spacing, value, said })),
					}).run(tell(said, $.model.aim))
				}
				const still = Math.abs(pull.dx) < 1 && Math.abs(pull.dy) < 1
				const changes = Object.entries(spaced).flatMap(([prop, now]) =>
					still || selected.styles[prop] === now
						? []
						: [{ _tag: "SetStyle" as const, layer: selected.id, prop, value: now }],
				)
				return (changes.length === 0 ? $.evolve({}) : edit(changes))
					.evolve({ drag: released })
					.run(...untold())
			},
			// given up: the layer is drawn where the board has it, and the others are told so
			GaveUp: () => $.evolve({ drag: released, resizing: null, guides: [] }).run(...untold()),
			Freed: ({ frame, spot }) => {
				const own = layers.find((each) => each.id === spot.layer)
				if (
					own === undefined ||
					own.locked ||
					readFile($.queries)?.archived === true ||
					!canTake(layers, frame, own.id)
				) {
					return $.model
				}
				const last = arranged(layers, own.page ?? undefined)
					.inside(frame)
					.at(-1)
				return edit([
					...(own.parent === frame
						? []
						: [
								{
									_tag: "MoveLayer" as const,
									layer: own.id,
									home: { parent: frame },
									place: placeBetween(last?.place ?? "", null),
								},
							]),
					...outOfFlow([own], [spot]),
					...anchors([...layers, { id: own.id, parent: frame, styles: {} }], [own.id]),
				])
			},
			MovedLayer: ({ layer, phase, dx, dy, from, copy, into: entered }) => {
				const zoom = $.model.camera.zoom
				const crop = cropOf(layers, parentOf(layers.find((each) => each.id === layer)))
				// a picture carried in its crop is put right under it: it stays in it, and covers it
				const into = crop === undefined ? entered : null
				const to = {
					left: kept(from.x + dx / zoom, whole),
					top: kept(from.y + dy / zoom, whole),
				}
				const { left, top } = crop === undefined ? to : covering(crop, to)
				// the layers picked with it, placed by offsets in pixels and not locked, go as far
				const along = nudged(
					$.model.selected === layer
						? layers.filter((each) => each.id !== layer && alsoOf($.model).includes(each.id))
						: [],
					{ x: kept(dx / zoom, whole), y: kept(dy / zoom, whole) },
				)
				const carried = [...new Set(along.map((change) => change.layer))].map((id) => ({
					layer: id,
					styles: Object.fromEntries(
						along.flatMap((change) =>
							change._tag === "SetStyle" && change.layer === id
								? [[change.prop, change.value ?? ""]]
								: [],
						),
					),
				}))
				const own = layers.find((each) => each.id === layer)
				const was = own?.styles ?? {}
				const by = { x: kept(dx / zoom, whole), y: kept(dy / zoom, whole) }
				// kept to another edge than its frame's left or top, it goes as far by that one
				const gesture = {
					layer,
					styles: {
						...(constraintOf(was, "x") === "start"
							? { left: `${left}px` }
							: shifted(was, "x", by.x, by.x)),
						...(constraintOf(was, "y") === "start"
							? { top: `${top}px` }
							: shifted(was, "y", by.y, by.y)),
					},
				}
				// with alt the layers stay, and copies of them go that far, each just over its own
				if (copy === true) {
					const going = [gesture, ...carried]
					const { changes, made: copies } = copiesOf(
						layers,
						going.flatMap(({ layer: id, styles }) => {
							const own = layers.find((each) => each.id === id)
							return own === undefined || heldIn(layers, own, going)
								? []
								: [{ layer: own, spot: { ...after(layers, own), styles } }]
						}),
						`copy-${minted}`,
					)
					return phase === "end"
						? addCopies(changes, copies).run(...untold())
						: $.evolve({
								drag: dragging($.model.drag, Drag.Copying({ layers: [...comingOf(changes)] })),
							}).run(tell(null, $.model.aim))
				}
				if (phase !== "end") {
					return $.evolve({
						drag: dragging($.model.drag, Drag.Moving({ said: gesture, along: carried })),
					}).run(tell(gesture, $.model.aim))
				}
				// carried alone into another frame, it goes there
				const { lie } = $.model
				const size =
					lie === null ? undefined : { width: lie.width / zoom, height: lie.height / zoom }
				if (
					into !== undefined &&
					into !== null &&
					own !== undefined &&
					!own.locked &&
					alsoOf($.model).length === 0 &&
					canTake(layers, into.frame, layer)
				) {
					return edit([
						...carriedInto(
							own,
							// one kept to the middle is drawn half its size before its left or top
							{
								left: left - (constraintOf(was, "x") === "center" ? (size?.width ?? 0) / 2 : 0),
								top: top - (constraintOf(was, "y") === "center" ? (size?.height ?? 0) / 2 : 0),
							},
							into,
							arranged(layers, own.page ?? undefined).inside(into.frame),
							size,
						),
						...(into.slot === null
							? anchors([...layers, { id: layer, parent: into.frame, styles: {} }], [layer])
							: []),
					])
						.evolve({ drag: released })
						.run(...untold())
				}
				const placed = Object.entries(gesture.styles).filter(([prop, value]) => was[prop] !== value)
				const changes = [
					...placed.map(([prop, value]) => ({
						_tag: "SetStyle" as const,
						layer,
						prop,
						value,
					})),
					...along,
				]
				return (changes.length === 0 ? $.evolve({}) : edit(changes))
					.evolve({ drag: released })
					.run(...untold())
			},
			ToggledComponent: toggleComponent,
			AddedInstance: () => {
				if (selected === undefined || (!selected.component && selected.master === null)) {
					return $.model
				}
				const fresh = `${selected.id}-i${minted}`
				return edit(instanced(layers, selected, fresh)).evolve({ selected: fresh, made })
			},
			InsertedInstance: ({ component: id }) => {
				const component = layers.find((each) => each.id === id && each.component && !each.deleted)
				const home = shownPage()
				if (component === undefined || home === undefined) {
					return $.model
				}
				// in the middle of what the stage shows, each a step from the last so two never hide one
				// another; unmeasured, a little in from the page's corner
				const { camera, view } = $.model
				const step = (made % 8) * 24
				const spot = {
					x: (view === null ? camera.x + 48 : camera.x + view.width / 2 / camera.zoom - 100) + step,
					y:
						(view === null ? camera.y + 48 : camera.y + view.height / 2 / camera.zoom - 100) + step,
				}
				const fresh = `${id}-i${minted}`
				// a frame picked holds it, laying it out; an instance's parts are not its own to add to
				const into = selected?.kind === "frame" && selected.master === null ? selected : undefined
				return edit(inserted(layers, component, fresh, { page: home.id, spot, into })).evolve({
					selected: fresh,
					made,
				})
			},
			WentToComponent: () => {
				const component = layers.find((each) => each.id === selected?.master && !each.deleted)
				return component === undefined
					? $.model
					: $.evolve({
							selected: component.id,
							page: pageOf(layers, component) ?? $.model.page,
						})
			},
			Detached: () =>
				selected === undefined || selected.master === null
					? $.model
					: edit(detached(layers, selected, `${selected.id}-d${minted}-`)).evolve({ made }),
			PickedFonts: ({ files }) => {
				const fonts = files.flatMap((file) => {
					const kind = fontKindOf(file.name, file.type)
					return kind === undefined ? [] : [new File([file], file.name, { type: kind })]
				})
				return fonts.length < files.length
					? $.evolve({ error: "A font is a .woff2, .woff, .ttf or .otf file." })
					: $.evolve({ error: null }).run(bringingFonts(FontsFrom.Files({ files: fonts }), []))
			},
			WantedFont: ({ from, texts }) =>
				$.evolve({ error: null })
					.run(bringingFonts(from, texts))
					// it goes by Kira's server and back: said at once, and gone when the font is there
					.send(
						ToastProvider,
						showToast({
							id: FONTS_COMING,
							title: from._tag === "Files" ? "Adding the fonts…" : `Adding ${from.family}…`,
							timeout: FONTS_WAIT,
						}),
					),
			BroughtFonts: ({ brought, texts }) => {
				const missed = brought.flatMap((font) =>
					font._tag === "Missed" ? [`${font.name}: ${font.reason}`] : [],
				)
				const changes = fontChanges(fontsOf(canvas), brought)
				const [family] = changes.flatMap((change) =>
					change._tag === "SetFont" ? [change.family] : [],
				)
				const worn =
					family === undefined
						? []
						: texts.map((layer) => ({
								_tag: "SetStyle" as const,
								layer,
								prop: "font-family",
								value: fontStack(family),
							}))
				const put = (
					changes.length === 0 ? $.evolve({ error: null }) : edit([...changes, ...worn])
				).send(ToastProvider, closeToast(FONTS_COMING))
				// in a toast: the page's own line of what went wrong goes as the ones kept are carried
				return missed.length === 0
					? put
					: put.send(
							ToastProvider,
							showToast({ id: "fonts:missed", title: missed.join("\n"), variant: "danger" }),
						)
			},
			RemovedFont: ({ family }) => edit([{ _tag: "SetFont", family, file: null }]),
			PickedFill: ({ file: picked }) => {
				if (selected === undefined) {
					return $.model
				}
				const layer = selected.id
				return picked.type.startsWith("image/")
					? $.evolve({ error: null }).run(
							storedAs($.props.id, picked, (file, reason) =>
								DesignPageMessage.StoredFill({ layer, file, reason }),
							),
						)
					: $.evolve({ error: "Only a picture can fill a layer." })
			},
			// over what it is painted with already, an instance by its component's
			StoredFill: ({ layer, file, reason }) => {
				if (file === null) {
					return $.evolve({ error: reason ?? "That picture could not be stored." })
				}
				const held = drawn(layers).find((each) => each.id === layer)
				const text = held?.kind === "text"
				const fills = [pictured(`/api/files/${file}`), ...readFills(held?.styles ?? {}, text)]
				return edit(
					writeFills(fills, text).map(([prop, value]) => ({
						_tag: "SetStyle" as const,
						layer,
						prop,
						value: value === "" ? null : value,
					})),
				)
			},
			Worded: ({ text, words }) => {
				const layer = layers.find((each) => each.id === text)
				return selected === undefined || layer === undefined
					? $.model
					: edit(worded(selected, layer, words))
			},
			Dressed: ({ styles }) => {
				const changes = restyledAll(() => styles)
				return changes.length === 0 ? $.model : edit(changes).evolve({ tint: null, recolor: null })
			},
			Oriented: ({ how }) => {
				const changes = restyledAll((layer) => oriented(layer.styles, how))
				return changes.length === 0 ? $.model : edit(changes)
			},
			// a refused color, size or text's words are no longer shown: the board's are
			// a text refused while it waited: the page leaves it, and says what was typed for it is gone
			// an add's layers answered are read now: they are no longer on their way
			Edited: ({ reason, added: heard = [] }) =>
				reason !== null && waitingText($.model.mode, layers)
					? $.evolve({
							error:
								$.model.held === "" &&
								($.model.mode._tag !== "Typing" || ($.model.mode.words ?? "") === "")
									? reason
									: `${reason} What was typed for it was not kept.`,
							...NOT_DRAGGED,
							mode: Mode.Idle(),
							held: "",
						})
					: $.evolve(
							reason === null
								? // what is said about another change stays: SEEN, a change that failed was no
									// longer said once an earlier one's answer came
									{
										coming: ($.model.coming ?? []).filter((each) => !heard.includes(each.id)),
									}
								: { error: reason, ...NOT_DRAGGED },
						),
			HeldKey: ({ key }) => {
				if (!waitingText($.model.mode, layers)) {
					return $.model
				}
				// Escape ends the words, as it does in a text that is open, and keeps them: the text is
				// made with them. With nothing typed there is nothing to keep
				if (key === "Escape") {
					return $.model.held === "" || $.model.mode._tag !== "Typing"
						? $.evolve({ mode: Mode.Idle(), held: "" })
						: $.evolve({ mode: Mode.Ending({ layer: $.model.mode.layer }) })
				}
				return $.evolve({
					held: (held) => aheadAfter({ words: held, ended: false }, key)?.words ?? held,
				})
			},
			PressedUndo: () => {
				const step = undoStep($.model.steps)
				if ($.model.steps.busy || step._tag === "None") {
					return $.model
				}
				const from = step._tag === "Line" ? step.seq : null
				const busy = $.evolve({ steps: (steps) => ({ ...steps, busy: true }), ...NOT_DRAGGED })
				const heard = Command.map((settled: typeof UndoSettled.Type) =>
					steppedBy("undo", from, settled),
				)
				// a redo is taken back by its line, as the board's latest change walks past it
				return step._tag === "Line"
					? busy.run(undoChange(step.seq).pipe(heard))
					: busy.run(undoLastIn({ type: "doc", id: $.props.id }).pipe(heard))
			},
			PressedRedo: () => {
				const step = redoStep($.model.steps)
				if ($.model.steps.busy) {
					return $.model
				}
				return step._tag === "Line"
					? $.evolve({ steps: (steps) => ({ ...steps, busy: true }), ...NOT_DRAGGED }).run(
							undoChange(step.seq).pipe(
								Command.map((settled) => steppedBy("redo", step.seq, settled)),
							),
						)
					: $.set($.model).send(ToastProvider, showToast(NOTHING_TO_REDO))
			},
			Stepped: (stepped) => {
				const { by, from, reason, line } = stepped
				const next = $.evolve({
					steps: (steps) => afterStep(steps, { by, from, done: reason === null, line }),
				})
				const toast = stepToast($.props.id, stepped)
				// a toast is heard as it shows; a step without one is said for a screen reader here
				return Option.isSome(toast)
					? next.send(ToastProvider, showToast(toast.value))
					: next.evolve({
							said: (said) => ({
								words: by === "undo" ? "Undone" : "Redone",
								count: said.count + 1,
							}),
						})
			},
		})
	},
	head: ({ queries }) => [
		Head.title(
			Option.match(AsyncResult.value(queries.file), {
				onNone: () => "Design",
				onSome: ({ doc }) => doc.title.trim() || "Untitled",
			}),
		),
	],
	view: keptDrawn((h, model) => {
		const file = readFile(h.queries)
		const canvas = readCanvas(h.queries)
		const missing = unread(h.queries.file, h.queries.canvas)
		if (canvas === undefined && missing === "none") {
			return NoSuchPage(h, { key: "no-such-design", props: { what: "design" } })
		}
		const pages = [...(canvas?.pages ?? [])].sort(byPlace)
		const tint = model.tint
		// the color being dragged is drawn as if the layer held it
		// what the others are dragging is drawn as they drag it, and this page's own drag over that
		const theirs = model.points.flatMap((point) =>
			point.gesture === undefined || point.gesture === null ? [] : [point.gesture],
		)
		// SEEN by a new person: a shape drawn showed up seconds later, once the board had answered,
		// and the drag looked as if it had done nothing. What this page asked for is drawn at once
		const before = withComing(canvas?.layers ?? [], [
			...(model.coming ?? []),
			...copiesIn(model.drag),
		])
			.map(gesturedBy([...theirs, ...shownBy(model.drag)]))
			.map(sizedBy(model.resizing?.sized ?? []))
			.map(writtenBy(model.written ?? null))
			.map((layer) =>
				tint !== null && layer.id === tint.layer && shared(layer, tint.props) === tint.was
					? {
							...layer,
							styles: {
								...layer.styles,
								...Object.fromEntries(tint.props.map((prop) => [prop, tint.value])),
							},
						}
					: layer,
			)
		// the colors used in what is picked, and one of them shown everywhere as what it is becoming
		const within =
			model.selected === null ? [] : pickedWithin(before, [model.selected, ...alsoOf(model)])
		const recolor = model.recolor ?? null
		const recoloring = new Set(recolor === null ? [] : within.map((layer) => layer.id))
		const layers =
			recolor === null
				? before
				: before.map((layer) =>
						recoloring.has(layer.id) ? recoloredBy(recolor, tokensOf(canvas))(layer) : layer,
					)
		const page = pages.find((each) => each.id === model.page) ?? pages[0]
		const { tops, inside } = arranged(layers, page?.id)
		// what the canvas draws: each instance filled with its component's layers
		const drawnAll = drawn(layers)
		const stage = arranged(drawnAll, page?.id)
		const showing = presentingOf(model.mode)
		const pen = penOf(model.mode)
		const typing = typingOf(model.mode)
		// where the last link followed went, while it is still a frame on a page; else the page's own
		const followed =
			showing === null || showing.trail.length === 0
				? undefined
				: linkTarget(layers, showing.trail.at(-1) ?? "")
		const presentingFrame = showing === null ? undefined : (followed ?? tops[showing.at])
		const locked = file?.archived === true
		// SEEN on the live board: an archived design kept its layer picked, the inspector open and
		// its fields looking as if they could be changed. An archived file is looked at: nothing
		// in it is picked
		const selected = locked ? undefined : layers.find((layer) => layer.id === model.selected)
		// what the inspector shows: an instance with the styles it is drawn with, its component's under
		// its own, and a text with how the words picked in it are drawn, or all of them
		const onShow = drawnAll.find((each) => each.id === selected?.id) ?? selected
		const also = new Set(locked ? [] : alsoOf(model))
		// with several picked, what they hold alike is shown and what differs is "Mixed"
		const inspected =
			onShow === undefined
				? undefined
				: mixedAcross(
						shownAs(onShow, typedIn(model.mode, layers)),
						drawnAll.filter((each) => also.has(each.id) && each.id !== onShow.id),
					)
		const pickedId = locked ? null : model.selected
		// the frame whose layout guides are drawn: the one picked, or the nearest around what is
		const guided = locked
			? undefined
			: guidedFrame(layers, model.selected, model.guidesHidden === true)
		// where the selected layer's handles go, while it may be changed and is not being typed in
		const handled =
			selected === undefined ||
			selected.locked ||
			locked ||
			typing !== null ||
			model.box === null ||
			// a tool's press is its own, at the edge of what is picked too
			inHand(model.mode) ||
			// a phone cannot change a layer: handles there invite a drag that would
			onAPhone(model.view)
				? null
				: framed(model.box, model.lie)
		// where each layer picked is drawn, the selected one first
		const pickedBoxes =
			selected === undefined || model.box === null
				? []
				: [
						model.box,
						...model.alsoBoxes.flatMap((each) => (also.has(each.layer) ? [each.box] : [])),
					]
		// what a right click is about: every layer under the pointer, or what is picked
		const under = model.choice?.under ?? []
		const menuPage = pageOfMenu(model.choice?.menu.target ?? null)
		const menuOn = {
			selected,
			count: 1 + also.size,
			look: model.copiedStyles !== null,
			drawn: model.box !== null,
		}
		// the others who have this design open, by name; this person's own tabs are not others
		const mine = meOf(h.queries.me)?.email
		const nameOf = (email: string) =>
			peopleOf(h.queries.people).find((person) => person.email === email)?.name ?? email
		// who made a version: a person by name, a bot by its app's name
		const bots = Option.getOrElse(AsyncResult.value(h.queries.bots), () => [])
		const byOf = (by: string) => bots.find((bot) => bot.id === by)?.client ?? nameOf(by)
		const working = model.atWork ?? []
		const others = model.here
			.filter((email) => email !== mine)
			.map((email) => ({ id: email, name: nameOf(email) }))
		const leader = followedNow(model.following, {
			page: (pages.find((each) => each.id === model.page) ?? pages[0])?.id ?? null,
			camera: model.camera,
		})
		const versions = Option.getOrElse(
			AsyncResult.value(h.queries.versions),
			(): ReadonlyArray<CanvasVersion> => [],
		)

		// the open comments on layers, with the layer each is about while it is still there
		const thread = Option.getOrElse(AsyncResult.value(h.queries.thread), () => [])
		const commented = thread.flatMap((message) => {
			if (
				message.parent !== null ||
				message.archived ||
				message.resolved ||
				message.spot === null
			) {
				return []
			}
			const layer = layers.find((each) => each.id === message.spot?.item && !each.deleted)
			return [
				{
					id: message.id,
					layer,
					// about a layer once, and that layer is no more: not so a comment on a point
					gone:
						layer === undefined &&
						(message.spot.item !== undefined || message.spot.place === undefined),
					place: layer === undefined ? Infinity : layers.indexOf(layer),
					quote: message.spot.quote,
					pinned: message.spot.place,
				},
			]
		})
		// the comments on a point, and those whose layer is gone, each where it was put on the page shown
		const strays = (model.pinsHidden === true ? [] : commented).flatMap((each) =>
			each.layer !== undefined || each.pinned === undefined || each.pinned.page !== page?.id
				? []
				: [
						{
							comment: each.id,
							label: each.quote,
							gone: each.gone,
							x: (each.pinned.x - model.camera.x) * model.camera.zoom,
							y: (each.pinned.y - model.camera.y) * model.camera.zoom,
						},
					],
		)
		// the frame a layer links to, while it is one on a page
		const linkedTo = (layer: Layer) =>
			layer.link === null ? undefined : linkTarget(layers, layer.link)
		const talkedOf = (layer: Layer) => commented.filter((each) => each.layer === layer).length
		// the layers talked about, each with its first open comment: their pins on the canvas
		const talked = layers.flatMap((layer) => {
			const said = commented.filter((each) => each.layer === layer)
			return said[0] === undefined
				? []
				: [{ layer: layer.id, comment: said[0].id, count: said.length, label: labelOf(layer) }]
		})
		// the place picked with the comment tool, with the box to write in beside it
		const picked = commentingAt(model.mode)
		const boxAt = picked === null ? null : boxPlace(picked, model.camera, model.view)
		const commentBox =
			picked === null || boxAt === null || picked.page !== page?.id
				? []
				: [
						h.span
							.key("comment-dot")
							.attrs({ "aria-hidden": "true", ...sx(styles.commentDot) })
							.style({ left: `${boxAt.pin.x}px`, top: `${boxAt.pin.y}px` }),
						h.div
							.key("comment-box")
							.attrs(sx(styles.commentBox))
							.style({ left: `${boxAt.left}px`, top: `${boxAt.top}px` })
							.children(
								CommentBox(h, {
									key: `comment-box:${h.props.id}`,
									props: { home: h.props.id, spot: spotAt(picked, layers) },
									onEmit: () => DesignPageMessage.LeftPlace(),
								}),
							),
					]
		// the tools, beside the canvas: the one in hand is the mode's
		const strip =
			!locked &&
			page !== undefined &&
			ToolStrip(h, {
				inHand:
					model.mode._tag === "Panning"
						? "pan"
						: model.mode._tag === "Commenting"
							? "comment"
							: pen === null
								? (armedOf(model.mode) ?? "move")
								: "pen",
				// a picture goes in the frame picked, or on empty canvas in a frame of its own
				picture: h.label
					.key("image")
					.attrs({
						title: "Add a picture — ⇧⌘K",
						...sx(chrome.icon, styles.picker),
					})
					.children(
						h.input
							.key("image")
							.attrs({
								type: "file",
								accept: ACCEPTED_PICTURES,
								multiple: "",
								"aria-label": "Add a picture",
								...sx(visuallyHidden),
							})
							.value("")
							.ref(PictureInput)
							.on("change", ({ files }) =>
								files.length === 0
									? undefined
									: DesignPageMessage.PickedPictures({ pictures: heldPictures(files) }),
							),
						Icon(h, "image"),
					),
				to: {
					move: () => DesignPageMessage.PickedSelect(),
					pan: () => DesignPageMessage.ToggledPan(),
					comment: () => DesignPageMessage.ToggledComment(),
					pen: () => DesignPageMessage.ToggledPen(),
					shape: (kind) => DesignPageMessage.ClickedAdd({ kind }),
				},
			})

		const panels = model.panels ?? "shown"
		// the name is renamed where it stands: in the header, or over the canvas when that is away
		const title =
			file === undefined
				? undefined
				: FileTitle(h, {
						title: file.title,
						archived: locked,
						naming: model.naming ?? NAME_SHOWN,
						wrap: (step) => DesignPageMessage.Naming({ step }),
					})
		// who else is here: the bots at work, then the people, each pressed to follow. They are drawn
		// once: in the right panel's top row while the panel is there, else in the header
		const faces = () =>
			h.div
				.attrs({
					role: "group",
					"aria-label": "Also here",
					...sx(styles.here),
				})
				.children(
					// a bot is here while it works: its face beside the people's
					working.map((each) =>
						h.span
							.key(`bot:${each.bot}`)
							.attrs({
								role: "img",
								"aria-label": `${each.name}, working`,
								title: `${each.name}, working`,
							})
							.children(
								BotFace(h, {
									bot: facing(each),
									size: "sm",
									state: model.calm === true ? "idle" : "working",
								}),
							),
					),
					others.map((who) =>
						h.button
							.key(who.id)
							.attrs({
								type: "button",
								"aria-pressed": leader === who.id ? "true" : "false",
								"aria-label": `Follow ${who.name}`,
								title:
									leader === who.id
										? `Following ${who.name}: move the view or press Escape to stop`
										: `${who.name}: press to see what they see`,
								...sx(styles.person),
							})
							.style(leader === who.id ? { boxShadow: `0 0 0 2px ${personColor(who.id)}` } : {})
							.on("click", DesignPageMessage.PressedPerson({ person: who.id }))
							.children(Avatar(h, who, 20)),
					),
				)
		// the zoom is in the right panel's top row while the panel shows: the inspector, with no
		// frame tool in hand; the corner has it where the panel is put away, or holds comments
		const zoomInPanel =
			panels === "shown" && model.side._tag !== "Comments" && armedOf(model.mode) !== "frame"
		return Page(
			h,
			{
				// with no canvas there is nothing to give the room to
				barless: panels === "minimal" && canvas !== undefined,
				trail: designTrail({
					title: file?.title ?? "Design",
					project: projectsOf(h.queries.projects).find((each) => each.id === file?.project),
					under: Option.getOrUndefined(AsyncResult.value(h.queries.file))?.under ?? null,
					prefix: prefixShown(h.queries.me),
					phone: onAPhone(model.view),
				}),
				current: title,
				actions: [
					(others.length > 0 || working.length > 0) && !zoomInPanel && faces(),
					file !== undefined &&
						!locked &&
						ShareMenu(h, {
							key: `share:${file.id}`,
							props: { rows: designLinks(selected !== undefined) },
							onEmit: (event) => DesignPageMessage.ClickedShareLink({ value: event.value }),
						}),
					file !== undefined &&
						!locked &&
						FileMenu(h, {
							key: `file:${file.id}`,
							props: {
								id: file.id,
								title: file.title,
								archived: locked,
								list: "designs",
								// a picture or the HTML of the layer picked, where a file is saved from
								// the same four rows whatever is picked, so Archive stays under the pointer
								// (SEEN, KIR-247: with nothing picked they collapsed to one line); with nothing
								// picked they are off, and say why
								exports: [
									...SAVES.map(({ value, label }) => {
										const none =
											selected === undefined
												? loneFrame(layers, page?.id) === undefined ||
													model.loneBox === undefined ||
													model.loneBox === null
												: model.box === null
										return {
											value,
											label: none ? `${label} · pick a frame first` : label,
											disabled: none,
										}
									}),
									{
										value: "hidden",
										label: "Hide panels",
										disabled: false,
										checked: panels === "hidden",
									},
									{
										value: "minimal",
										label: "Only the name and the tools",
										disabled: false,
										checked: panels === "minimal",
									},
									{
										value: DEEP_PICK,
										label: "Click picks the deepest layer",
										disabled: false,
										checked: model.deep === true,
									},
									{
										value: NUMBER_ZOOM,
										label: "Zoom using number keys",
										disabled: false,
										checked: model.digits === true,
									},
									{
										value: PIXEL_GRID,
										label: "Pixel grid, from 600%",
										disabled: false,
										checked: model.pixelsOff?.includes("grid") !== true,
									},
									{
										value: PIXEL_SNAP,
										label: "Snap to whole pixels",
										disabled: false,
										checked: model.pixelsOff?.includes("snap") !== true,
									},
									{ value: NUDGE, label: "Nudge settings", disabled: false },
									{
										value: LAYOUT_GUIDES,
										label: "Layout guides",
										disabled: false,
										checked: model.guidesHidden !== true,
									},
									{
										value: RULERS,
										label: "Rulers",
										disabled: false,
										checked: model.rulers === true,
									},
									{
										value: CALM_BOTS,
										label: "Show bots at work without motion",
										disabled: false,
										checked: model.calm === true,
									},
									// a phone looks, presents and comments: the panels, the keys and the pointer's own
									// ways are not its to set, so the menu holds only what it can use
								].filter((row) => !onAPhone(model.view) || PHONE_FILE_ROWS.has(row.value)),
							},
							onEmit: (event) =>
								event._tag === "PickedRename"
									? DesignPageMessage.Naming({ step: NameStep.Opened({ was: event.was }) })
									: exportOf(event.value),
						}),
					// with no design read there is nothing to present, talk about or copy
					...(canvas === undefined && missing !== "loading"
						? []
						: [
								// the header's actions keep their places too: one that does not apply is off, and
								// its title says what it waits for
								Button(h, { size: "sm", emphasis: "ghost" })
									.attrs({
										title:
											tops.length > 0
												? "Show the frames of this page one at a time"
												: "Add a frame to present it",
									})
									.disabled(tops.length === 0)
									.on("click", DesignPageMessage.ClickedPresent())
									.children("Present"),
								Button(h, { size: "sm", emphasis: "ghost" })
									.attrs({ "aria-pressed": model.side._tag === "Comments" ? "true" : "false" })
									.on("click", DesignPageMessage.ClickedComments())
									.children(commented.length > 0 ? `Comments ${commented.length}` : "Comments"),
								// the selected layer's HTML to copy. Not on a phone: it ran over the file's name
								h.span
									.key("layer-tools")
									.attrs(sx(styles.layerTools))
									.children(
										// one weight with File, Present and Comments beside it
										Button(h, { size: "sm", emphasis: "ghost" })
											.key("copy-html")
											.attrs({
												title:
													selected === undefined
														? "Pick a layer to copy its HTML"
														: "Copy the picked layer's HTML",
											})
											.disabled(selected === undefined)
											.on("click", DesignPageMessage.ClickedCopyHtml())
											.children("Copy HTML"),
									),
							]),
				],
			},
			file !== undefined &&
				locked &&
				FileMenu(h, {
					key: `archived:${file.id}`,
					props: { id: file.id, title: file.title, archived: true, list: "designs" },
					onEmit: only({}),
				}),
			// no canvas to draw: said in words, in place of panels and a stage nobody could use
			canvas === undefined && missing !== "loading"
				? h.div
						.attrs(sx(styles.root))
						.children(
							NotLoaded(h, { key: "not-loaded", props: { what: "this design", page: true } }),
						)
				: h.div.attrs(sx(styles.root)).children(
						// where this person last looked is read as the file opens, and kept as it changes
						file !== undefined &&
							h.span
								.key("read-places")
								.attrs({ "aria-hidden": "true", hidden: "" })
								.onMount(
									ReadPlaces({ design: file.id }).pipe(
										Mount.map((places) => DesignPageMessage.ReadPlaces({ places })),
									),
								),
						file !== undefined &&
							page !== undefined &&
							model.framing === "done" &&
							model.fitted !== undefined &&
							h.span
								.key("keep-place")
								.attrs({ "aria-hidden": "true", hidden: "" })
								.onMount(
									KeepPlace({
										design: file.id,
										page: page.id,
										camera: model.camera,
										fitted: model.fitted,
									}),
								),
						model.nudging === true &&
							NudgeSettings(h, {
								far: model.farNudge ?? FAR_NUDGE,
								set: (px) => DesignPageMessage.SetFarNudge({ px }),
								closed: DesignPageMessage.ShownNudge({ open: false }),
							}),
						presentingFrame !== undefined &&
							Present(h, {
								title: file?.title ?? "the design",
								frame: { id: presentingFrame.id, label: labelOf(presentingFrame) },
								at: followed === undefined ? (showing?.at ?? 0) : null,
								count: tops.length,
								html: aloneHtml(engineCanvas(canvas), presentingFrame.id),
								faces: fontFaces(engineCanvas(canvas)),
								page: { background: page?.background, tokens: tokensOf(canvas) },
								to: {
									stepped: (by) => DesignPageMessage.SteppedPresent({ by }),
									closed: () => DesignPageMessage.ClosedPresent(),
									pressed: (key) => DesignPageMessage.PressedPresentKey({ key }),
									followed: (frame) => DesignPageMessage.FollowedLink({ frame }),
								},
							}),
						ContextMenu(h, {
							key: "layers-here",
							state: model.choice?.menu ?? contextMenuClosed,
							onStateChange: (menu) => DesignPageMessage.ChangedChoice({ menu }),
							entries:
								menuPage !== null
									? pageEntries(pages.length)
									: under.length > 0
										? choices(layers, under)
										: layerEntries(menuOn),
							onSelect: (event) => {
								if (menuPage !== null) {
									return pageAsked(event, menuPage)
								}
								if (under.length === 0) {
									return layerPicked(event, menuOn)
								}
								const layer = chosen(event)
								return layer === undefined
									? undefined
									: DesignPageMessage.PickedLayer({ layer, shift: false })
							},
							// a field typed in keeps the browser's own menu, for its spelling and its paste
							disabled:
								locked ||
								typing !== null ||
								model.renaming !== null ||
								(model.renamingPage ?? null) !== null ||
								commentingAt(model.mode) !== null,
							view: (area) =>
								placeKept(h, () =>
									h.div.attrs(sx(styles.both)).children(
										panels === "shown" &&
											SidePanel(h, {
												locked,
												tab: model.sideTab ?? "design",
												theme:
													model.sideTab === "theme"
														? Theme(h, {
																locked,
																query: model.themeQuery ?? "",
																describing: model.describing ?? null,
																tokens: tokensOf(canvas),
																textStyles: textStylesOf(canvas),
																fonts: fontsOf(canvas),
																to: {
																	searched: (query) => DesignPageMessage.SearchedTheme({ query }),
																	tokenSet: (name, value) =>
																		DesignPageMessage.SetToken({ name, value }),
																	tokenAdded: (kind) => DesignPageMessage.AddedToken({ kind }),
																	tokenRenamed: (from, to) =>
																		DesignPageMessage.RenamedToken({ from, to }),
																	tokenCopied: (name) => DesignPageMessage.CopiedToken({ name }),
																	describing: (name) => DesignPageMessage.DescribingToken({ name }),
																	tokenDescribed: (name, words) =>
																		DesignPageMessage.DescribedToken({ name, words }),
																	themeCopied: () => DesignPageMessage.CopiedTheme(),
																	themePasted: () => DesignPageMessage.PressedPasteTheme(),
																	textStyleSet: (name, value) =>
																		DesignPageMessage.SetTextStyle({ name, value }),
																	textStyleAdded: () => DesignPageMessage.AddedTextStyle(),
																	fontsPicked: (files) =>
																		DesignPageMessage.PickedFonts({ files: [...files] }),
																	fontRemoved: (family) =>
																		DesignPageMessage.RemovedFont({ family }),
																},
															})
														: [],
												menuArea: area,
												components: ComponentList(h, {
													locked,
													components: componentsOf(layers).map((each) => ({
														id: each.id,
														name: each.name,
													})),
													to: {
														inserted: (component) =>
															DesignPageMessage.InsertedInstance({ component }),
													},
												}),
												pages: PageList(h, {
													locked,
													pages,
													page: page?.id,
													renaming: model.renamingPage ?? null,
													menuArea: area,
													to: {
														added: () => DesignPageMessage.ClickedAddPage(),
														picked: (id) => DesignPageMessage.PickedPage({ page: id }),
														renaming: (id) => DesignPageMessage.RenamingPage({ page: id }),
														renamed: (id, name) =>
															DesignPageMessage.RenamedPage({ page: id, name }),
														moved: (id, over, side) =>
															DesignPageMessage.MovedPage({ page: id, over, side }),
														idle: () => DesignPageMessage.Pointed(),
													},
												}),
												tops,
												inside,
												selected: pickedId,
												also,
												hovered: model.hovered ?? null,
												renaming: model.renaming,
												folded: new Set(model.folded ?? []),
												versionsOpen: model.versionsOpen === true,
												find: model.find ?? "",
												stepped: model.stepped ?? null,
												versions,
												byOf,
												linkedTo,
												talkedOf,
												after: AgentEdits(h, {
													key: `agent-edits:${h.props.id}`,
													props: { id: h.props.id, locked },
												}),
												to: {
													tabbed: (tab) => DesignPageMessage.PickedSideTab({ tab }),
													picked: (layer, shift) => DesignPageMessage.PickedLayer({ layer, shift }),
													hovered: (layer) => DesignPageMessage.Hovered({ layer }),
													renaming: (layer) => DesignPageMessage.RenamingLayer({ layer }),
													renamed: (layer, name) => DesignPageMessage.RenamedLayer({ layer, name }),
													flagged: (layer, slot) => DesignPageMessage.ToggledFlag({ layer, slot }),
													dropped: (drop) => DesignPageMessage.DroppedLayer(drop),
													folded: (frame) => DesignPageMessage.ToggledFold({ frame }),
													shown: (layer) => DesignPageMessage.ShownPicked({ layer }),
													versionPicked: (mark) => DesignPageMessage.ClickedVersion({ mark }),
													versionsToggled: (open) => DesignPageMessage.ToggledVersions({ open }),
													found: (text) => DesignPageMessage.TypedFind({ text }),
													stepped: (layer, shift) => DesignPageMessage.SteppedRow({ layer, shift }),
													idle: () => DesignPageMessage.Pointed(),
													// ⌘D as the canvas hears it; any other key the canvas answers, as there
													pressed: (pressed) =>
														pressed.mod && !pressed.alt && pressed.key.toLowerCase() === "d"
															? DesignPageMessage.PressedDuplicate()
															: heardOnRow(pressed)
																? DesignPageMessage.PressedStageKey(pressed)
																: undefined,
												},
											}),
										panels !== "hidden" && strip,
										area(h.div.attrs({ tabindex: "-1" }), "layer-canvas", styles.around).children(
											Stage(
												h,
												{
													camera: model.camera,
													tops: stage.tops,
													inside: stage.inside,
													selected: pickedId,
													hovered: locked ? null : (model.hovered ?? null),
													deep: model.deep === true,
													panning: model.mode._tag === "Panning",
													commenting: model.mode._tag === "Commenting",
													background: page?.background,
													typing,
													refused: model.refused,
													archived: locked,
													shows:
														model.mode._tag === "Typing" && model.mode.shows !== undefined
															? { content: model.mode.shows, runs: model.mode.showsRuns }
															: undefined,
													caretAt: model.mode._tag === "Typing" ? (model.mode.at ?? null) : null,
													drop: model.drop,
													// what a copy or a cut puts on the clipboard: every layer picked
													html:
														selected === undefined
															? null
															: copiedHtml(
																	pickedHtml(engineCanvas(canvas), layers, [selected.id, ...also]),
																	h.props.id,
																),
													pointers: model.points.flatMap((point) =>
														model.pointersHidden !== true &&
														point.page === page?.id &&
														point.x !== null &&
														point.y !== null
															? [
																	{
																		key: `${point.from}:${point.tab}`,
																		name: nameOf(point.from),
																		color: personColor(point.from),
																		words: point.words,
																		x: (point.x - model.camera.x) * model.camera.zoom,
																		y: (point.y - model.camera.y) * model.camera.zoom,
																	},
																]
															: [],
													),
													atWork: inFrames(working, layers),
													calm: model.calm === true,
													also,
													lone:
														selected === undefined
															? (loneFrame(layers, page?.id)?.id ?? null)
															: null,
													guided: guided?.id ?? null,
													guidesHidden: model.guidesHidden === true,
													// layers meet the guides dragged out of the rulers, while they are shown
													...(model.rulers === true
														? {
																snapGuides: guidesOnScreen(
																	rulerGuidesIn(page?.guides),
																	model.camera,
																),
															}
														: {}),
													theirs: new Map([
														...ringed(working, model.calm === true),
														...model.points.flatMap(
															(point): ReadonlyArray<readonly [string, string]> =>
																point.layer === null
																	? []
																	: [[point.layer, personColor(point.from)]],
														),
													]),
													handles:
														handled !== null && pickedBoxes.length > 1
															? { ...boxAround(pickedBoxes), turn: 0 }
															: handled,
													turns: pickedBoxes.length < 2,
													size:
														selected === undefined ||
														locked ||
														typing !== null ||
														model.box === null
															? null
															: sizeSaid(pickedBoxes, model.lie, model.camera.zoom),
													talked: model.pinsHidden === true ? [] : talked,
													strays,
													pins: model.pins,
													tokens: tokensOf(canvas),
													fonts: fontsOf(canvas),
													pen: pen === null ? null : penShown(pen, model.camera),
													marquee: model.marquee,
													armed: armedOf(model.mode),
													guides: model.guides,
													measures: model.measures,
													points: pointsShown(
														{ ...model, pathPoints: pointsOf(model.mode) },
														layers,
													),
													to: (message) => message,
												},
												GuideOverlay(h, {
													box: model.guidedBox,
													guides: guided?.guides ?? null,
													zoom: model.camera.zoom,
												}),
												model.pixelsOff?.includes("grid") !== true && PixelGrid(h, model.camera),
												model.rulers === true &&
													Rulers(h, {
														camera: model.camera,
														view: model.view,
														guides: rulerGuidesIn(page?.guides),
														guiding: model.guiding ?? null,
														to: (dragged) => DesignPageMessage.DraggedGuide(dragged),
													}),
												// the space between a flex frame's layers and inside its edges, to drag
												SpacingHandles(h, {
													zones:
														selected === undefined ||
														model.within === undefined ||
														model.within === null ||
														pickedBoxes.length > 1
															? []
															: zonesOf(
																	drawnAll.find((each) => each.id === selected.id) ?? selected,
																	layers,
																	model.within,
																),
													frame: model.mode._tag === "Idle" ? handled : null,
													zoom: model.camera.zoom,
													pulling: model.drag._tag === "Spacing" ? model.drag : null,
													pulled: (pull) => DesignPageMessage.SpacingPulled({ pull }),
												}),
												// an open gradient's handles, over the layer's own
												GradientHandles(h, {
													layer: drawnAll.find((each) => each.id === selected?.id),
													picking: model.side._tag === "Inspector" ? model.picking : null,
													frame: handled,
													tokens: tokensOf(canvas),
													tinted: (props, value, live) =>
														DesignPageMessage.Tinted({ props: [...props], value, live }),
												}),
												// the pen's keys are not on the screen anywhere else
												pen !== null &&
													h.p
														.attrs({ role: "status", ...sx(styles.hint) })
														.children(
															pen.points.length === 0
																? "Click to start a path, or the end of one to go on with it."
																: "Click to add a point. Enter keeps the path, Escape puts the pen away.",
														),
												model.mode._tag === "Commenting" &&
													model.mode.at === null &&
													h.p
														.attrs({ role: "status", ...sx(styles.hint) })
														.children(
															"Click a layer to comment on it, or any other point of the page.",
														),
												armedOf(model.mode) !== null &&
													h.p
														.attrs({ role: "status", ...sx(styles.hint) })
														.children(
															armedOf(model.mode) === "text"
																? "Click where the text goes, or drag to set how wide it is."
																: armedOf(model.mode) === "frame"
																	? `Drag on the canvas to draw it, or click to add it at ${sizeWords(presetNamed(model.preset))}.`
																	: "Drag on the canvas to draw it, or click to add it at its starting size.",
														),
												pen === null &&
													armedOf(model.mode) === null &&
													model.mode._tag !== "Commenting" &&
													model.stacking === "saying" &&
													h.p
														.attrs({ role: "status", ...sx(styles.hint) })
														.children(
															"This frame stacks its layers. To place one freely, turn on its Absolute position.",
														),
												// someone brought an earlier version back: said to everyone on the design, since
												// what they made after it has left the canvas without a word otherwise
												pen === null &&
													model.stacking !== "saying" &&
													earlierShown(versions) &&
													h.p
														.attrs({ role: "status", ...sx(styles.hint) })
														.children(
															"An earlier version is shown. What was made after it is kept: bring it back from Versions.",
														),
												// a phone looks, presents and comments. Said while there is something to look at, or
												// a person would press on a layer and take the page for broken
												pen === null &&
													model.stacking !== "saying" &&
													!earlierShown(versions) &&
													!locked &&
													tops.length > 0 &&
													h.p
														.key("look-only")
														.attrs(sx(styles.hint, styles.phoneOnly))
														.children(PHONE_LOOKS),
												model.error !== null &&
													h.div
														.attrs(sx(styles.notice))
														.children(InlineNotice(h, { tone: "danger", text: model.error })),
												h.div
													.key("said")
													.attrs({ role: "status", ...sx(visuallyHidden) })
													.children(
														model.said.words !== "" &&
															h.span.key(`said-${model.said.count}`).children(model.said.words),
													),
												// while the pen is up its hint says what to do, and the canvas takes its clicks
												pen === null &&
													canvas !== undefined &&
													tops.length === 0 &&
													h.div.attrs(sx(styles.empty)).children(
														h.p.children("Nothing on this page yet."),
														// SEEN as a newcomer: the whiteboard's empty page says which keys draw and that a
														// picture pastes or drops; this one said only "Add a frame". A phone has no keys, and
														// changes nothing
														!locked &&
															h.p
																.attrs(sx(styles.wideText, styles.emptyHint))
																.children(
																	"Press ",
																	Kbd(h, "F", { size: "sm" }),
																	" and drag out a frame, then ",
																	Kbd(h, "R", { size: "sm" }),
																	" for a box, ",
																	Kbd(h, "O", { size: "sm" }),
																	" for an ellipse, ",
																	Kbd(h, "T", { size: "sm" }),
																	" for words.",
																),
														!locked &&
															h.p
																.attrs(sx(styles.wideText, styles.emptyHint))
																.children(EMPTY_PASTE),
														// a phone looks, presents and comments: what it would add has nowhere to be styled
														!locked &&
															h.p
																.attrs(sx(styles.phoneOnly))
																.children("Add to it on a wider screen."),
														// the one thing a phone can do with it: take its link to where it can be drawn on
														!locked &&
															h.span
																.attrs(sx(styles.phoneOnly, styles.emptyAction))
																.children(
																	Button(h, { size: "sm" })
																		.on("click", DesignPageMessage.ClickedCopyLink())
																		.children("Copy link to open it on a computer"),
																),
														!locked &&
															h.span
																.attrs(sx(styles.wideOnly, styles.emptyAction))
																.children(
																	Button(h, { size: "sm" })
																		.on("click", DesignPageMessage.ClickedAddFirst())
																		.children("Add a frame"),
																),
													),
												// the canvas kit's zoom: fit, the selection and 100% are in its level's menu
												h.div.attrs(sx(styles.zoom, zoomInPanel && styles.zoomOnPhone)).children(
													ZoomControl(h, {
														zoom: model.camera.zoom,
														selection: selected !== undefined,
														actualSizeKey: keysOf("zoomReset"),
														// a phone has no keys to name
														noKeys: onAPhone(model.view),
														onZoomOut: DesignPageMessage.ClickedZoom({ direction: -1 }),
														onZoomIn: DesignPageMessage.ClickedZoom({ direction: 1 }),
														onPick: (value) => DesignPageMessage.PickedZoom({ value }),
													}),
												),
											),
											// beside the stage, not in it: what is typed in the box is not the canvas's keys
											...commentBox,
											...PanelsAway(h, {
												panels,
												name: title,
												shown: DesignPageMessage.ShowedPanels(),
											}),
											model.mode._tag === "Saying" &&
												WordsSaying(h, {
													words: model.mode.words,
													color: personColor(mine ?? ""),
													at:
														model.aim === null
															? {
																	x: (model.view?.width ?? 0) / 2,
																	y: (model.view?.height ?? 0) / 2,
																}
															: {
																	x: (model.aim.x - model.camera.x) * model.camera.zoom,
																	y: (model.aim.y - model.camera.y) * model.camera.zoom,
																},
													typed: (words) => DesignPageMessage.SaidWords({ words }),
													ended: (by) => DesignPageMessage.EndedWords({ by }),
												}),
										),
									),
								),
						}),
						model.side._tag === "Comments"
							? h.aside.attrs({ "aria-label": "Comments", ...sx(styles.comments) }).children(
									ThreadPanel(h, {
										key: `comments:${h.props.id}`,
										props: {
											homeType: "doc",
											home: h.props.id,
											archived: locked,
											heading: "Comments",
											// with the comment tool a new one is written where it is put, on the canvas
											spot:
												selected === undefined || model.mode._tag === "Commenting"
													? null
													: {
															quote: labelOf(selected).slice(0, 500),
															at: Math.max(0, layers.indexOf(selected)),
															item: selected.id,
															// where its pin is now, at the layer's top right corner, in the
															// page's own pixels: where it stays if the layer is deleted
															...(model.box === null || page === undefined
																? {}
																: {
																		place: {
																			page: page.id,
																			x: Math.round(
																				(model.box.x + model.box.width) / model.camera.zoom +
																					model.camera.x,
																			),
																			y: Math.round(
																				model.box.y / model.camera.zoom + model.camera.y,
																			),
																		},
																	}),
														},
											gone: commented.flatMap(({ id, gone }) => (gone ? [id] : [])),
											finds: true,
											order: commented.toSorted((a, b) => a.place - b.place).map((each) => each.id),
											open: model.side.open,
										},
										onEmit: (event) =>
											event._tag === "OpenedSpot"
												? DesignPageMessage.OpenedComment({ id: event.id })
												: event._tag === "CanceledSpot"
													? DesignPageMessage.CanceledComment()
													: undefined,
									}),
								)
							: panels !== "shown"
								? false
								: Inspector(h, {
										top: PanelTop(h, {
											here: (others.length > 0 || working.length > 0) && faces(),
											zoom: model.camera.zoom,
											selection: selected !== undefined,
											actualSizeKey: keysOf("zoomReset"),
											toggles: [
												{
													value: DEEP_PICK,
													label: "Click picks the deepest layer",
													checked: model.deep === true,
												},
												{
													value: PIXEL_GRID,
													label: "Pixel grid, from 600%",
													checked: model.pixelsOff?.includes("grid") !== true,
												},
												{
													value: PIXEL_SNAP,
													label: "Snap to whole pixels",
													checked: model.pixelsOff?.includes("snap") !== true,
												},
												{
													value: LAYOUT_GUIDES,
													label: "Layout guides",
													checked: model.guidesHidden !== true,
												},
												{
													value: RULERS,
													label: "Rulers",
													checked: model.rulers === true,
												},
												{
													value: POINTERS,
													label: "Other people's pointers",
													checked: model.pointersHidden !== true,
												},
												{
													value: PINS,
													label: "Comments on the canvas",
													checked: model.pinsHidden !== true,
												},
											],
											picked: (value) => exportOf(value) ?? DesignPageMessage.PickedZoom({ value }),
										}),
										instead:
											armedOf(model.mode) === "frame" &&
											FramePresets(h, {
												key: "frame-sizes",
												props: { current: model.preset },
												onEmit: ({ name }) => DesignPageMessage.PickedPreset({ name }),
											}),
										picked: 1 + alsoOf(model).length,
										...(model.eachSide !== undefined && { eachSide: model.eachSide }),
										borderSide:
											model.borderSide?.layer === selected?.id
												? (model.borderSide?.side ?? "all")
												: "all",
										layer: inspected?.layer,
										mixed: inspected?.mixed ?? new Set(),
										locked,
										picking: model.picking,
										typing: model.typing ?? null,
										page,
										spare: pages.length > 1,
										frames: selected === undefined ? [] : framesFor(selected, layers),
										targets: linkTargets(pages, layers),
										colors: colorsIn(layers),
										refusals: model.refusals ?? 0,
										used: usedColors(within, tokensOf(canvas)),
										recolor,
										tokens: tokensOf(canvas),
										fonts: fontsOf(canvas),
										textStyles: textStylesOf(canvas),
										parent:
											selected?.parent === null || selected === undefined
												? undefined
												: layers.find((each) => each.id === selected.parent),
										component: layers.find((each) => each.id === selected?.master && !each.deleted),
										texts: textsOf(layers, selected?.master ?? ""),
										saves:
											selected === undefined
												? false
												: ExportSection(h, {
														kind: selected.kind,
														drawn:
															model.box === null
																? null
																: {
																		width: model.box.width / model.camera.zoom,
																		height: model.box.height / model.camera.zoom,
																	},
														settings: model.exports?.[selected.id] ?? [FIRST_EXPORT],
														formats: formatsFor(selected.kind, model.formats ?? []),
														picked: Math.max(1, pickedBoxes.length),
														pages:
															pickedBoxes.length > 1 &&
															[selected.id, ...also].every(
																(id) => layers.find((each) => each.id === id)?.kind === "frame",
															),
														to: {
															changed: (settings) =>
																DesignPageMessage.ChangedExports({ layer: selected.id, settings }),
															saved: () => DesignPageMessage.ClickedExportAll(),
															combined: () => DesignPageMessage.ClickedCombinedPdf(),
															copied: (as) =>
																as === "png"
																	? DesignPageMessage.ClickedCopyPng()
																	: DesignPageMessage.ClickedCopyCode({ as }),
														},
													}),
										connect: ConnectAgent(h, { key: "connect-agent", props: {} }),
										computed: model.computed,
										drawn:
											model.lie === null
												? null
												: {
														width: model.lie.width / model.camera.zoom,
														height: model.lie.height / model.camera.zoom,
													},
										to: {
											colorNamed: (color) => DesignPageMessage.NamedColor({ color }),
											textStyleUsed: (style) => DesignPageMessage.UsedTextStyle({ style }),
											textStyleMade: () => DesignPageMessage.MadeTextStyle(),
											componentToggled: () => DesignPageMessage.ToggledComponent(),
											instanceAdded: () => DesignPageMessage.AddedInstance(),
											wentToComponent: () => DesignPageMessage.WentToComponent(),
											detached: () => DesignPageMessage.Detached(),
											worded: (text, words) => DesignPageMessage.Worded({ text, words }),
											fontWanted: (from) =>
												DesignPageMessage.WantedFont({
													from,
													texts: textsPicked(model, layers).map((text) => text.id),
												}),
											shaded: (content, live) => DesignPageMessage.Shaded({ content, live }),
											fillPicked: (file) => DesignPageMessage.PickedFill({ file }),
											aligned: (how) => DesignPageMessage.Aligned({ how }),
											stroked: (width) => DesignPageMessage.Stroked({ width }),
											moved: (frame) => DesignPageMessage.MovedInto({ frame }),
											linked: (frame) => DesignPageMessage.Linked({ frame }),
											pageNamed: (name) =>
												DesignPageMessage.NamedPage({ page: page?.id ?? "", name }),
											pageRemoved: () => DesignPageMessage.RemovedPage({ page: page?.id ?? "" }),
											pageBackground: (value) =>
												DesignPageMessage.PaintedPage({ page: page?.id ?? "", value }),
											screened: (width, height) => DesignPageMessage.Screened({ width, height }),
											picking: (prop) => DesignPageMessage.TogglePicker({ prop }),
											eachSide: (label) => DesignPageMessage.ToggledEachSide({ label }),
											borderSided: (side) => DesignPageMessage.PickedBorderSide({ side }),
											tinted: (props, value, live) =>
												DesignPageMessage.Tinted({ props: [...props], value, live }),
											named: (name) => DesignPageMessage.Named({ name }),
											wrote: (content) => DesignPageMessage.Wrote({ content }),
											typed: (content) => DesignPageMessage.Typed({ content }),
											styled: (props, value) =>
												DesignPageMessage.Styled({ props: [...props], value }),
											absoluted: () => DesignPageMessage.ToggledAbsolute(),
											sized: (axis, as) => DesignPageMessage.PickedSizing({ axis, as }),
											constrained: (axis, as) => DesignPageMessage.PickedConstraint({ axis, as }),
											laidOut: (as) => DesignPageMessage.PickedLayout({ as }),
											dressed: (styles) => DesignPageMessage.Dressed({ styles: [...styles] }),
											guided: (text) => DesignPageMessage.GuidesSet({ text }),
											recolored: (from, to, live) =>
												DesignPageMessage.Recolored({ from, to, live }),
											oriented: (how) => DesignPageMessage.Oriented({ how }),
											hiddenToggled: (layer) =>
												DesignPageMessage.ToggledFlag({ layer, slot: "hidden" }),
										},
									}),
					),
		)
	}),
})

/** The design page, with the clipboard its copies go to. */
export const DesignPage = DesignPageMade.pipe(
	Component.provide(CopyText.layer),
	Component.provide(OpenTab.layer),
	Component.provide(CopyHtml.layer),
	Component.provide(PickScreenColor.layer),
)

export { anchors, centredOn, designTrail, nudged }
