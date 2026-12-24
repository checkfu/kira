import { Run } from "@kira/board/Runs"
import { TEXT_MARKS } from "./TextMarks.ts"
import type { PropDef } from "@kira/board/Canvas"
import type { CanvasEdited } from "@kira/board/Designs"
import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { penMessages } from "./Pen.ts"
import { Holding, Into, Slot, Spot } from "./Flow.ts"
import { Edge, Found } from "./Resize.ts"
import { pointMessages } from "./PathEdit.ts"

// The canvas of a design file: its top frames side by side on a plane the camera moves over.
// A layer is drawn as the element it is, with the styles it holds, and laid out by the
// browser: what the canvas shows is the HTML and CSS itself, not a picture of it.

export type Layer = Omit<CanvasEdited["layers"][number], "opening" | "props"> & {
	// a page older than slots decodes it to none, so every layer read holds it
	readonly opening: boolean
	// what a component takes, as the door wrote it: a page older than props reads none
	readonly props?: ReadonlyArray<PropDef> | undefined
}

export const Box = Schema.Struct({
	x: Schema.Finite,
	y: Schema.Finite,
	width: Schema.Finite,
	height: Schema.Finite,
})
export type Box = typeof Box.Type
const Where = Schema.Literals(["before", "after", "inside"])
export type Where = typeof Where.Type

/**
 * What a layer carried on the canvas and let go over another asks: into it, or beside it on the
 * side nearer the pointer. `part` is how far along the layer under the pointer it is, 0 to 1.
 * A frame takes it inside over its middle half, and beside it over its outer quarters; a frame
 * that already holds it keeps it inside wherever over that frame it is let go, so a short carry
 * near a frame's edge does not put the layer out beside the frame.
 */
export const aimedWhere = (over: {
	readonly frame: boolean
	readonly part: number
	/** whether the layer under the pointer holds the one carried */
	readonly holds: boolean
}): Where =>
	over.frame && (over.holds || (over.part > 0.25 && over.part < 0.75))
		? "inside"
		: over.part < 0.5
			? "before"
			: "after"

/** What the stage tells the page: what was pressed, how the wheel moved, which key. */
/** A guide drawn where a carried layer snapped, in the stage's pixels. */
export const GuideLine = Schema.Struct({
	x1: Schema.Finite,
	y1: Schema.Finite,
	x2: Schema.Finite,
	y2: Schema.Finite,
})

/** How the selected layer lies in its box: its own size before any turn, and its turn in all. */
export const Lie = Schema.Struct({
	width: Schema.Finite,
	height: Schema.Finite,
	turn: Schema.Finite,
})

export const stageMessages = {
	/** a press on a layer, or on the empty canvas (null) */
	PressedLayer: { layer: Schema.NullOr(Schema.String), shift: Schema.Boolean },
	/** the wheel moved at (x, y) on the stage; with the zoom key held, or a pinch, it zooms */
	ScrolledWheel: {
		x: Schema.Finite,
		y: Schema.Finite,
		dx: Schema.Finite,
		dy: Schema.Finite,
		zoom: Schema.Boolean,
	},
	/** clicked at (x, y) on the stage with the comment tool, over this layer or over none */
	CommentedAt: { x: Schema.Finite, y: Schema.Finite, layer: Schema.NullOr(Schema.String) },
	/** clicked at (x, y) on the stage with Z held: a step in, or out with alt */
	ZoomedAt: { x: Schema.Finite, y: Schema.Finite, out: Schema.Boolean },
	/**
	 * two fingers moved on the stage: how much further apart they are, about their middle at
	 * (x, y), and how far that middle moved. The stage's pixels.
	 */
	Pinched: {
		x: Schema.Finite,
		y: Schema.Finite,
		scale: Schema.Finite,
		dx: Schema.Finite,
		dy: Schema.Finite,
	},
	PressedStageKey: {
		key: Schema.String,
		code: Schema.String,
		mod: Schema.Boolean,
		shift: Schema.Boolean,
		alt: Schema.Boolean,
	},
	/** where the selected layer is on the stage, in the stage's own pixels; null when it is not drawn */
	Measured: { box: Schema.NullOr(Box), lie: Schema.NullOr(Lie) },
	/** what the selected layer is drawn with, for the properties the inspector shows */
	Computed: { values: Schema.Record(Schema.String, Schema.String) },
	/** where each layer picked beside the selected one is, in the stage's own pixels */
	MeasuredAlso: { boxes: Schema.Array(Schema.Struct({ layer: Schema.String, box: Box })) },
	/** where each layer picked is in the frame that holds it */
	MeasuredSpots: {
		spots: Schema.Array(Spot),
		/** and where what the selected frame holds is in it; null for a layer that is no frame */
		held: Schema.optional(Schema.NullOr(Holding)),
	},
	/** where the page's only frame is when nothing is picked, in the stage's own pixels */
	MeasuredLone: { box: Schema.NullOr(Box) },
	/** where the frame whose layout guides are shown is, in the stage's own pixels */
	MeasuredGuided: { box: Schema.NullOr(Box) },
	/** where the frame a followed bot is in is, in the stage's own pixels */
	MeasuredLed: { frame: Schema.String, box: Box },
	/** where each layer with open comments has its top right corner, in the stage's own pixels */
	Pinned: {
		pins: Schema.Array(Schema.Struct({ layer: Schema.String, x: Schema.Finite, y: Schema.Finite })),
	},
	/** a layer's pin was clicked: its first open comment is opened */
	ClickedPin: { comment: Schema.String },
	/** how large the stage is, and where everything drawn on it is, in the stage's own pixels */
	Viewed: {
		width: Schema.Finite,
		height: Schema.Finite,
		all: Schema.NullOr(Box),
		/** the page's first frame: what a phone opens on */
		first: Schema.optional(Schema.NullOr(Box)),
	},
	/** the pointer moved over the stage, in the stage's own pixels; null when it left */
	MovedPointer: {
		at: Schema.NullOr(Schema.Struct({ x: Schema.Finite, y: Schema.Finite })),
		/** the frame the pointer is over, if any: where a layer added by its tool goes */
		over: Schema.optional(Schema.NullOr(Schema.String)),
	},
	/** a layer is being dragged over this place: where it would go is marked; null when nowhere */
	DraggedOver: { mark: Schema.NullOr(Box) },
	/**
	 * a layer was carried: how far, in the stage's pixels. `from` is where it was pressed, for one
	 * placed by its offsets; left out, one its frame lays out followed the pointer, and the end of
	 * it is only the following coming home
	 */
	MovedLayer: {
		layer: Schema.String,
		phase: Schema.Literals(["start", "move", "end"]),
		dx: Schema.Finite,
		dy: Schema.Finite,
		from: Schema.optional(Schema.Struct({ x: Schema.Finite, y: Schema.Finite })),
		/** alt is held: it stays, and a copy of it is carried */
		copy: Schema.optional(Schema.Boolean),
		/** another frame is under the pointer: let go here, it goes into it */
		into: Schema.optional(Schema.NullOr(Into)),
	},
	/**
	 * a layer laid out by its frame was let go with ⌘ held, or over a frame that lays nothing out: it
	 * is put there at an absolute position
	 */
	Freed: { frame: Schema.String, spot: Spot },
	/**
	 * A carry or a resize was given up: Escape was pressed, or the browser took the pointer away
	 * (a touch that became a scroll, a call coming in). Nothing of it is kept.
	 */
	GaveUp: {},
	/** the distances shown while alt is held over a layer, from the selected one */
	Measuring: { lines: Schema.Array(Schema.Struct({ ...GuideLine.fields, label: Schema.String })) },
	/** where a carried layer snapped, drawn as lines across its frame; none once let go */
	Guided: { lines: Schema.Array(GuideLine) },
	/** a layer pressed and let go without moving: it alone is selected, not those picked with it */
	TappedLayer: { layer: Schema.String },
	/** a press on the canvas beside the frame being played */
	PressedOffPlay: {},
	/** ⌘-right-click: every layer drawn there, the front one first, to pick one from */
	Listed: { layers: Schema.Array(Schema.String) },
	/** a right click: the menu opens for this layer, or with none for the canvas */
	AskedMenu: { layer: Schema.NullOr(Schema.String) },
	/** the layer a press would pick where the pointer is; none off the layers */
	Hovered: { layer: Schema.NullOr(Schema.String) },
	/** a box is being drawn around layers: what it spans, in the stage's pixels; null once let go */
	Marquee: { box: Schema.NullOr(Box) },
	/**
	 * the box was let go: the layers whole inside it, in their order; with `adds`, to go beside what
	 * is picked
	 */
	Marqueed: { layers: Schema.Array(Schema.String), adds: Schema.Boolean },
	/**
	 * with a shape's tool in hand, the canvas was pressed and let go: the box dragged out, in the
	 * stage's pixels (no wider than the press when it was a click), and the layer pressed on
	 */
	Drew: {
		box: Box,
		over: Schema.NullOr(Schema.String),
		/** where that layer and each frame holding it start, in the stage's pixels */
		homes: Schema.optional(
			Schema.Array(
				Schema.Struct({
					layer: Schema.String,
					x: Schema.Finite,
					y: Schema.Finite,
					/** where in its flow the box is, for a frame that lays its layers out */
					slot: Schema.optional(Schema.NullOr(Slot)),
				}),
			),
		),
	},
	/**
	 * a dragged layer was let go: before or after the layer it is over, or inside that frame; with
	 * alt held it stays, and a copy of it goes there
	 */
	DroppedLayer: {
		layer: Schema.String,
		over: Schema.String,
		where: Where,
		copy: Schema.optional(Schema.Boolean),
	},
	/**
	 * A layer laid out by its frame was carried and let go: over which layer and where, or over
	 * none. Said beside DroppedLayer, for the page to say why nothing moved when nothing did.
	 */
	LetGo: { layer: Schema.String, over: Schema.NullOr(Schema.String), where: Where },
	/** the selected layer was cut: its HTML is on the clipboard, and it goes */
	CutLayer: {},
	/** the shortcut for a copy of the selected layer beside it */
	PressedDuplicate: {},
	/** HTML was pasted onto the canvas */
	/** `near`: the top frame in view, where a paste with nothing selected goes */
	Pasted: { html: Schema.String, near: Schema.NullOr(Schema.String) },
	/** pictures were pasted onto the canvas: each as the browser holds it */
	PastedPictures: { pictures: Schema.Array(Schema.instanceOf(globalThis.File)) },
	/**
	 * Files were let go on the canvas: the pictures among them, where, and the frame there with
	 * where it starts and how wide it is, all in the stage's pixels.
	 */
	DroppedPictures: {
		pictures: Schema.Array(Schema.instanceOf(globalThis.File)),
		x: Schema.Finite,
		y: Schema.Finite,
		frame: Schema.NullOr(
			Schema.Struct({
				id: Schema.String,
				x: Schema.Finite,
				y: Schema.Finite,
				width: Schema.Finite,
			}),
		),
	},
	/** a page's file was let go on the canvas, with what was beside it, and where in the stage's pixels */
	DroppedHtml: {
		files: Schema.Array(Schema.instanceOf(globalThis.File)),
		x: Schema.Finite,
		y: Schema.Finite,
	},
	/**
	 * A component was dragged from the panel and let go on the canvas: which, where, and the frame
	 * there with where it starts, all in the stage's pixels.
	 */
	DroppedComponent: {
		component: Schema.String,
		x: Schema.Finite,
		y: Schema.Finite,
		frame: Schema.NullOr(Schema.String),
	},
	/** An icon was dragged from the panel and let go on the canvas: its HTML, and the frame there. */
	DroppedIcon: { html: Schema.String, frame: Schema.NullOr(Schema.String) },
	/** a handle of the selected layer was dragged: how far, in the stage's pixels */
	DraggedHandle: {
		edge: Edge,
		phase: Schema.Literals(["start", "move", "end"]),
		dx: Schema.Finite,
		dy: Schema.Finite,
		/** shift is held: the proportions stay */
		keep: Schema.optional(Schema.Boolean),
		/** alt is held: the middle stays */
		centre: Schema.optional(Schema.Boolean),
		/** ⌘ is held: a picture is cropped, not sized, and what is placed in a frame stays put */
		crop: Schema.optional(Schema.Boolean),
		/** as it starts: the layers picked, as they are drawn, the selected one first */
		found: Schema.optional(Schema.Array(Found)),
	},
	/** a handle pressed twice: its axis fits what is in the layer, or with alt fills its frame */
	FittedHandle: { edge: Edge, fill: Schema.Boolean },
	/** the turning handle above the selected layer was dragged: how far, in the stage's pixels */
	Turned: {
		phase: Schema.Literals(["start", "move", "end"]),
		dx: Schema.Finite,
		dy: Schema.Finite,
		shift: Schema.Boolean,
	},
	/** a text was pressed twice: its words are now typed in place */
	/** a text double-clicked, and where: its caret goes there */
	OpenedText: {
		layer: Schema.String,
		at: Schema.optional(Schema.Struct({ x: Schema.Finite, y: Schema.Finite })),
	},
	/** typing in place ended: the words as they were left, or null when it was given up */
	ClosedText: {
		layer: Schema.String,
		content: Schema.NullOr(Schema.String),
		runs: Schema.optional(Schema.Array(Run)),
	},
	/** a text typed in place holds these words now: kept once the typing pauses */
	TypedText: {
		layer: Schema.String,
		content: Schema.String,
		runs: Schema.optional(Schema.Array(Run)),
	},
	/** part of the words of a text typed in place was picked, in letters; none, only its caret moved */
	PickedPart: { layer: Schema.String, from: Schema.Int, to: Schema.Int },
	/** ⌘I or ⌘U in a text typed in place: on the words picked, or on all of them */
	/** a key pressed while a text just added waits to open: see WordsAhead.ts */
	HeldKey: { key: Schema.String },
	MarkedPart: { layer: Schema.String, mark: Schema.Literals(TEXT_MARKS) },
	...penMessages,
	...pointMessages,
	/** a drawing double-clicked: its points to be moved */
	OpenedPath: { layer: Schema.String },
} as const

/** A path being drawn with the pen, in the stage's own pixels: what the pen's sheet shows. */
export const StageMessage = UiSchema.TaggedEnum(stageMessages)
export type StageMessage = typeof StageMessage.Type
