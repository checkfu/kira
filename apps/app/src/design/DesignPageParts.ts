import { Html, HtmlCommand } from "effect/ui/html"
import { CanvasRef } from "./Stage.ts"
import { Component, Subscription } from "effect/ui"
import { AppCommand } from "../AppCommand.ts"
import { Random, Effect, Schema, Stream, Option } from "effect"
import { DesignPageMessage } from "./DesignPageMessages.ts"
import { readDeepPick } from "./Reach.ts"
import { readCalmBots } from "./AtWork.ts"
import { readFolds } from "./Folds.ts"
import { readPreset } from "./FramePresets.ts"
import { readNumberZoom } from "./NumberZoom.ts"
import { readPixelsOff } from "./Pixels.ts"
import { readFarNudge } from "./Nudge.ts"
import { formatsMade, undoToast, redoToast } from "../Kira.ts"
import { SAVES, saveOf } from "./DesignPageRead.ts"
import type { Rich } from "@kira/board/Runs"
import type { UndoSettled } from "../Kira.ts"
import type { Sized } from "./Resize.ts"
import type { Mode, Pen } from "./Mode.ts"
import { squared } from "./PathHandles.ts"

/**
 * A sheet over the canvas ended (the pen's, a path's points): the caret it had goes back to the
 * canvas, whose keys (Enter, Backspace, the arrows) are heard only while it has it.
 */
/** How long the stacking hint is on screen when nothing puts it away sooner. */
export const HINT_STAYS = "6 seconds"

/** The stacking hint after the next press: no longer said, and remembered as said. */
export const hintRested = (stacking: "saying" | "said" | undefined) =>
	stacking === undefined ? {} : { stacking: "said" as const }

/** Half of what a new frame is drawn as, to put its middle where the person looks. */
export const AROUND_HALF = { x: 80, y: 80 }
/** The room a frame made around a shape keeps about it, and half of a shape's starting size. */
export const AROUND_ROOM = 16
export const SHAPE_HALF = { x: 60, y: 60 }
/** How wide a press on the text tool must be dragged (on the screen) to be a box of its own, not a click. */
export const TEXT_DRAG_LEAST = 24
export const SCREEN_HALF = { x: 195, y: 422 }

/** The picture tool's file input, for ⇧⌘K to open. */
export const PictureInput = Html.ref("DesignPage.picture", "input")
export const PageInput = Html.ref("DesignPage.page", "input")

export const backToCanvas = () => HtmlCommand.focus(CanvasRef, () => Component.noop)

/**
 * Picks the random part of the ids this page makes for the layers it adds, once as it starts:
 * two pages on one design then never make the same id. A server runs no Command, so the
 * browser picks it; Back, forward and a reload pick it again.
 */
export const PickMint = AppCommand.make("DesignPage.PickMint", {}, () =>
	Random.nextIntBetween(0, 36 ** 8).pipe(
		Effect.map((n) => DesignPageMessage.PickedMint({ mint: n.toString(36) })),
	),
)

export const ReadDeep = AppCommand.make("DesignPage.ReadDeepPick", {}, () =>
	Effect.map(readDeepPick, (on) => DesignPageMessage.ReadDeepPick({ on })),
)

export const ReadCalm = AppCommand.make("DesignPage.ReadCalmBots", {}, () =>
	Effect.map(readCalmBots, (on) => DesignPageMessage.ReadCalmBots({ on })),
)

/** One list, so a design with none folded is seen not to change. */
export const NONE_FOLDED: ReadonlyArray<string> = []

export const ReadFolded = AppCommand.make(
	"DesignPage.ReadFolds",
	{ args: { design: Schema.String } },
	({ design }) =>
		Effect.map(readFolds(design), (folded) => DesignPageMessage.ReadFolds({ folded })),
)

export const ReadPreset = AppCommand.make("DesignPage.ReadPreset", {}, () =>
	Effect.map(readPreset, (name) => DesignPageMessage.ReadPreset({ name })),
)
export const ReadDigits = AppCommand.make("DesignPage.ReadNumberZoom", {}, () =>
	Effect.map(readNumberZoom, (on) => DesignPageMessage.ReadNumberZoom({ on })),
)

export const ReadPixels = AppCommand.make("DesignPage.ReadPixels", {}, () =>
	Effect.map(readPixelsOff, (off) => DesignPageMessage.ReadPixels({ off })),
)

export const ReadNudge = AppCommand.make("DesignPage.ReadFarNudge", {}, () =>
	Effect.map(readFarNudge, (px) => DesignPageMessage.ReadFarNudge({ px })),
)

export const ReadFormats = AppCommand.make("DesignPage.ReadFormats", {}, () =>
	Effect.map(formatsMade, (made) => DesignPageMessage.ReadFormats({ made })),
)

/** The File menu's choices of how a press picks and how bots are shown, beside the ways to save. */
export const DEEP_PICK = "deep-pick"
export const CALM_BOTS = "calm-bots"
export const NUMBER_ZOOM = "number-zoom"
export const PIXEL_GRID = "pixel-grid"
export const PIXEL_SNAP = "pixel-snap"
export const SAVE_VERSION = "save-version"
export const IMPORT_PAGE = "import-page"
export const IMPORT_WEB = "import-web"
export const NUDGE = "nudge-settings"
export const LAYOUT_GUIDES = "layout-guides"
export const RULERS = "rulers"
export const POINTERS = "pointers"
export const PINS = "pins"

/** What a phone's File menu keeps: where a file is saved from, and the bots' motion. The rest is for keys and a pointer. */
export const PHONE_FILE_ROWS: ReadonlySet<string> = new Set([
	...SAVES.map(({ value }) => value),
	CALM_BOTS,
])

/** Why something on the clipboard takes no layer's place. */
export const ONLY_COPIED_HERE = "Only layers copied in this design can replace the ones you picked."

/** The save a menu's pick asks for, if it names one. */
export const exportOf = (value: string) => {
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
	if (value === SAVE_VERSION) {
		return DesignPageMessage.LabellingVersion({ version: { was: "" } })
	}
	if (value === IMPORT_WEB) {
		return DesignPageMessage.ShownImportWeb({ open: true })
	}
	if (value === IMPORT_PAGE) {
		return DesignPageMessage.PressedImportHtml()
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
export const typingPaused = (layer: string, words: string, runs?: Rich["runs"]) =>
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
export const FONTS_COMING = "fonts:coming"
export const FONTS_WAIT = 60_000

/**
 * How long an add's answer waits for the canvas to be read again with what it added: until then
 * the layers it added are on their way, and the next add counts them and goes into them.
 */
export const READ_BACK = "5 seconds"
export const TOO_MANY = "That is too many layers to change at once."

/** Said of a layer put down before the design is read: there is no page to put it on yet. */
export const NOT_OPEN_YET = "This design is still opening. Try again in a moment."

/** Whether a text was just added to be written in, and the board has not made it yet. */
export const waitingText = (mode: Mode, layers: ReadonlyArray<{ readonly id: string }>) =>
	mode._tag === "Typing" && !layers.some((each) => each.id === mode.layer)

// an undo's or a redo's answer, as the page hears it
export const steppedBy = (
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
export const changesOf = (sized: ReadonlyArray<Sized>) =>
	sized.flatMap(({ layer, styles, was }) =>
		Object.entries(styles).flatMap(([prop, value]) =>
			value === was[prop] ? [] : [{ _tag: "SetStyle" as const, layer, prop, value }],
		),
	)

/** Where the pen's next point goes: where it is pressed, or with shift at an eighth of a turn. */
export const penTo = (pen: Pen, at: { readonly x: number; readonly y: number }, shift: boolean) => {
	const last = pen.points.at(-1)
	if (last === undefined || !shift) {
		return at
	}
	const by = squared({ x: at.x - last.x, y: at.y - last.y })
	return { x: last.x + by.x, y: last.y + by.y }
}
