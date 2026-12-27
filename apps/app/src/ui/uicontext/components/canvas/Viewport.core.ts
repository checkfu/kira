import { Component, Subscription, UiSchema } from "effect/ui"
import { Effect, Schema, Stream } from "effect"
import { Can } from "../domain/Permission.ts"
import { localeSource } from "../locale/key.ts"
import { makeRequestNonce } from "../RequestNonce.ts"
import { themeSource } from "../theme/key.ts"
import {
	boxToScreen,
	bringIntoView,
	Camera,
	centerOn,
	fitBounds,
	fitWidth,
	initialCamera,
	panBy,
	stepZoom,
	toScreen,
	toWorld,
	visibleBounds,
	wheelZoom,
	zoomAt,
} from "./Camera.ts"
import { defaultInk, defaultSticky, isLight } from "./Color.ts"
import { CropDrag, croppedBy, onPicture } from "./Crop.ts"
import {
	box,
	boxFromPoints,
	center,
	containsPoint,
	intersects,
	mainCluster,
	rotatePoint,
	round,
	thinPoints,
	union,
} from "@kira/board/SketchGeometry"
import type { Box, Point } from "@kira/board/SketchGeometry"
import {
	beside,
	seen,
	turned,
	turnIn,
	turnOver,
	unturned,
	wayUnturned,
} from "@kira/board/SketchTurn"
import type { Placed } from "@kira/board/SketchTurn"
import type { Side } from "@kira/board/SketchElbow"
import { isStep, KEY_SIDES, opposite, SIDE_MIDDLE, stepsBeside, stepToward } from "./Flowchart.ts"
import { bindDistance, Hold, holdAt, holdOf } from "@kira/board/SketchBinding"
import { withLinesFramed } from "./FrameLines.ts"
import {
	aim,
	ATTACH_PX,
	attachNear,
	handlePoints,
	HIT,
	HIT_COARSE,
	isBoard,
	local,
	marqueeCandidates,
	MarqueeTakes,
	pickTarget,
	shapesIn,
} from "./Hit.ts"
import type { Aim, SelectionHandles } from "./Hit.ts"
import { isLoop, placeLine, steppedAngle } from "./Line.ts"
import {
	alignChanges,
	ancestorsOf,
	applyChanges,
	ArrowHead,
	boundsOf,
	CanvasWire,
	CanvasChange as CanvasChangeSchema,
	CanvasCommand,
	create,
	createIn,
	Dash,
	descendantsOf,
	distributeChanges,
	FillStyle,
	connectorEnds,
	connectorVia,
	HandleName,
	indexScene,
	isConnector,
	isContainer,
	isHidden,
	isInside,
	isLocked,
	moveChanges,
	onTheBoard,
	namedByText,
	nextName,
	patch,
	textName,
	PathNode,
	reparent,
	resizeBox,
	resizeChanges,
	runCommand,
	selectionBounds,
	Shape,
	ShapeKind,
	shapesOf,
	topmost,
	unlocked,
	VerticalAlign,
} from "./Scene.ts"
import type { AlignEdge, CanvasChange, SceneIndex, TextStyle, VectorPath } from "./Scene.ts"
import {
	dragged,
	elbowHandles,
	endHeld,
	hasPoints,
	hasRuns,
	letGo,
	LineDrag,
	middles,
	pointsShown,
	runAt,
	without,
} from "./LineEdit.ts"
import { fitText, narrowest, resizeWords, scalesWords, sizedTexts, textBoxOf } from "./TextBox.ts"
import { ROUND, SKETCH_LEADING, stickyHeight } from "./Sketch.ts"
import { fitLabel, heightToHold, heldBy, labelOf } from "./Labels.ts"
import { PasteSource } from "./Clipboard.ts"
import { PasteAsk } from "./PasteAsk.ts"
import { centeredOn } from "./Svg.ts"
import { TextFormatAction, textFormatPatch } from "./TextFormat.ts"
import {
	isSpacingHandle,
	snapSpacing,
	spacingBar,
	spacingChange,
	spacingDelta,
	spacingSides,
	spacingValue,
	spacingZones,
} from "./Spacing.ts"
import { dragPart, nodeAt, partAt, placePath, smoothNode, toggleSmooth } from "./Path.ts"
import { dropGuide, guideAt, overRuler, RULER, RulerGuide, rulerAt, worldAt } from "./Rulers.ts"
import { FlowSlot, flowChanges, flowSlot, flowStep } from "./FlowDrop.ts"
import { gridSnapLines } from "./LayoutGrid.ts"
import { nearestGaps, onGrid, snapEdges, snapMove } from "./Snap.ts"
import type { Gap, Guide, SnapLine } from "./Snap.ts"

// The canvas's rules, for every host: its props, what it remembers, the messages a pointer, a finger,
// the keys and an agent send, and what each one does to the camera, the gesture and the scene. A host
// draws the model and turns its own input into these messages, with the shape and handle under the
// pointer found by `Hit.ts` or by its own drawing. `CanvasViewport` in ./Viewport.ts is the browser's;
// ../native/canvas/Viewport.ts is the phone's.

export const CanvasTool = /* @__PURE__ */ Schema.Literals([
	"select",
	"hand",
	"frame",
	"rect",
	"ellipse",
	"line",
	"arrow",
	"text",
	"sticky",
	"pen",
	"highlighter",
	"eraser",
	"comment",
	"laser",
	"diamond",
	"image",
	"path",
])
export type CanvasTool = typeof CanvasTool.Type

export const CanvasMode = /* @__PURE__ */ Schema.Literals(["design", "prototype", "inspect"])
export type CanvasMode = typeof CanvasMode.Type

/** Someone else in the file: their cursor and what they have selected. */
export const CanvasPeer = /* @__PURE__ */ Schema.Struct({
	id: Schema.String,
	name: Schema.String,
	/** their color, as CSS: "#e5484d" */
	color: Schema.String,
	/** where their pointer is, in world units; null when it's off the canvas */
	cursor: Schema.optional(Schema.NullOr(Schema.Struct({ x: Schema.Finite, y: Schema.Finite }))),
	selection: Schema.optional(Schema.Array(Schema.String)),
	/** their laser's line in their color: drawn while `held`, fading once it is not */
	laser: Schema.optional(
		Schema.Struct({
			held: Schema.Boolean,
			points: Schema.Array(Schema.Tuple([Schema.Finite, Schema.Finite])),
		}),
	),
})
export type CanvasPeer = typeof CanvasPeer.Type

/** A comment thread pinned to the canvas. */
export const CanvasPin = /* @__PURE__ */ Schema.Struct({
	id: Schema.String,
	x: Schema.Finite,
	y: Schema.Finite,
	/** who started the thread */
	author: Schema.String,
	color: Schema.optional(Schema.String),
	/** how many comments the thread holds */
	count: Schema.Finite,
	/** the first comment, for the pin's name */
	preview: Schema.optional(Schema.String),
	resolved: Schema.optional(Schema.Boolean),
})
export type CanvasPin = typeof CanvasPin.Type

export { CanvasWire }

/**
 * A prototype link on screen, as every host draws it: a dot on the layer's right edge, a curve to the
 * frame's left edge near its top, and an open arrowhead. Null when either end is gone.
 */
export const wireOnScreen = (
	index: SceneIndex,
	camera: Camera,
	wire: { readonly from: string; readonly to: string },
) => {
	const from = index.byId.get(wire.from),
		to = index.byId.get(wire.to)
	if (from === undefined || to === undefined) {
		return null
	}
	const a = toScreen(camera, { x: from.x + from.w, y: from.y + from.h / 2 })
	const b = toScreen(camera, { x: to.x, y: to.y + Math.min(to.h / 2, 80) })
	const dx = Math.max(40, Math.abs(b.x - a.x) / 2) * Math.sign(b.x - a.x || 1)
	const c2 = { x: b.x - dx, y: b.y }
	const angle = Math.atan2(b.y - c2.y, b.x - c2.x)
	const wing = (turn: number) => ({
		x: b.x - 9 * Math.cos(angle + turn),
		y: b.y - 9 * Math.sin(angle + turn),
	})
	const l = wing(-Math.PI / 7),
		r = wing(Math.PI / 7)
	return {
		start: a,
		d: `M${a.x} ${a.y} C${a.x + dx} ${a.y} ${c2.x} ${c2.y} ${b.x} ${b.y}`,
		head: `M${l.x} ${l.y} L${b.x} ${b.y} L${r.x} ${r.y}`,
	}
}

/** How new strokes, shapes and notes look: the whiteboard's style panel sets it. */
export const DrawStyle = /* @__PURE__ */ Schema.Struct({
	stroke: Schema.String,
	/** null leaves shapes unfilled */
	fill: Schema.NullOr(Schema.String),
	strokeWidth: Schema.Finite,
	dash: Dash,
	fontSize: Schema.Finite,
	sticky: Schema.String,
	route: Schema.Literals(["straight", "elbow", "curved"]),
	/** solid by default; hatching for a hand-drawn fill */
	fillStyle: Schema.optional(FillStyle),
	/** 0 to 1 */
	opacity: Schema.optional(Schema.Finite),
	/** the font family new text and notes take */
	font: Schema.optional(Schema.String),
	/** what new arrows start and end in */
	startHead: Schema.optional(ArrowHead),
	endHead: Schema.optional(ArrowHead),
	/** how hand-drawn new strokes are: 0 none, 1 some (when not set), 2 a lot */
	roughness: Schema.optional(Schema.Finite),
	/** new boxes' corners: round when not set */
	edges: Schema.optional(Schema.Literals(["sharp", "round"])),
	/** where new text sits in its line: left when not set */
	align: Schema.optional(Schema.Literals(["left", "center", "right"])),
	/** where the words inside a shape sit in it: the middle when not set */
	valign: Schema.optional(VerticalAlign),
})
export type DrawStyle = typeof DrawStyle.Type

export const CanvasViewportProps = /* @__PURE__ */ Schema.Struct({
	/** the canvas's accessible name: "Habit app — v2, Flows" */
	label: Schema.String,
	shapes: Schema.Array(Shape),
	selection: Schema.Array(Schema.String),
	tool: CanvasTool,
	/** design edits; prototype draws and links wires; inspect only selects and measures */
	mode: Schema.optional(CanvasMode),
	/** edit and comment by default; leave "edit" out for view and comment only */
	can: Schema.optional(Can(["edit", "comment"])),
	peers: Schema.optional(Schema.Array(CanvasPeer)),
	pins: Schema.optional(Schema.Array(CanvasPin)),
	/** the open pin: drawn raised */
	activePin: Schema.optional(Schema.NullOr(Schema.String)),
	wires: Schema.optional(Schema.Array(CanvasWire)),
	/** the style new shapes take; design defaults when absent */
	drawStyle: Schema.optional(DrawStyle),
	background: Schema.optional(Schema.Literals(["dots", "plain"])),
	/** a whiteboard's surface, as its color in the light: in the dark it is turned over as its ink is (`boardCss`) */
	sheet: Schema.optional(Schema.String),
	/**
	 * Where the zoom goes on a narrow canvas: at the top (the default), or at the start just above
	 * a bar of tools at the bottom, `above` pixels up, so nothing floats over the drawing's top
	 */
	/** where the zoom sits: at the end of the canvas's foot, or at its start, where its level is a press to 100%; `none` leaves it out */
	zoomSide: Schema.optional(Schema.Literals(["start", "end", "none"])),
	/** a zoom asked for from outside: what the zoom's menu picks ("fit", "selection", "2"), and a count that asks again */
	zoomTo: Schema.optional(
		Schema.NullOr(Schema.Struct({ value: Schema.String, ask: Schema.Finite })),
	),
	narrowZoom: Schema.optional(Schema.Struct({ above: Schema.Finite })),
	/** offer the grid as a choice, in the zoom menu and by Mod+': the app keeps what is chosen */
	gridChoice: Schema.optional(Schema.Boolean),
	/** say under the tools what the one in hand can do (`hintOf`) */
	hints: Schema.optional(Schema.Boolean),
	/** what a marquee selects: what it touches (the default), or only what is wholly inside it */
	marquee: Schema.optional(MarqueeTakes),
	/** snap to edges, centres and equal gaps while moving and resizing; on by default */
	snap: Schema.optional(Schema.Boolean),
	/**
	 * a grid's cell, in world units: what is moved, drawn and sized lands on it, and an arrow key goes
	 * one cell, with Mod held to go free. The dots are drawn on it, and it wins over `snap`
	 */
	snapGrid: Schema.optional(Schema.Finite),
	/** offer `snap` as a choice, by Alt+S: the app keeps what is chosen */
	snapChoice: Schema.optional(Schema.Boolean),
	/**
	 * a whiteboard drawn on with a stylus: with a drawing tool in hand a finger moves around the board
	 * and the stylus draws. Left out until one is used, which `UsedPen` says
	 */
	penMode: Schema.optional(Schema.Boolean),
	/** rulers along the top and left; drag from one to add a guide */
	rulers: Schema.optional(Schema.Boolean),
	/** lines across the page that moving and resizing snap to; drag one to move it, back onto its ruler to delete it */
	guides: Schema.optional(Schema.Array(RulerGuide)),
	/** draw frames' layout grids and snap to them; on by default */
	layoutGrids: Schema.optional(Schema.Boolean),
	minimap: Schema.optional(Schema.Boolean),
	/** screen pixels that bars floating over the canvas cover on each side; fitting to the page or a selection keeps clear of them */
	insets: Schema.optional(
		Schema.Struct({
			top: Schema.optional(Schema.Finite),
			right: Schema.optional(Schema.Finite),
			bottom: Schema.optional(Schema.Finite),
			left: Schema.optional(Schema.Finite),
		}),
	),
	/**
	 * Fit a shape (its id), several ("a,b,c") or everything ("all") into view. Each new value moves the camera once;
	 * add a suffix after a colon ("home:2") to ask again for the same shape.
	 */
	reveal: Schema.optional(Schema.NullOr(Schema.String)),
	/**
	 * Bring a shape (its id) into view the least it can, as picking it from a layer list should: the
	 * camera stays put when it's in view, keeps its zoom when it fits. Each new value acts once; add a
	 * suffix after a colon to ask again.
	 */
	show: Schema.optional(Schema.NullOr(Schema.String)),
	/**
	 * With `show`: words seen from too far off to read are come close to, as Find asks. A pick does
	 * not ask it: picking from an overview keeps the overview's zoom.
	 */
	showNear: Schema.optional(Schema.Boolean),
	/** Open a line or an arrow (its id) to change its points. Each new value acts once, as `show`'s do. */
	editLine: Schema.optional(Schema.NullOr(Schema.String)),
	/** Open a picture (its id) to crop it. Each new value acts once, as `show`'s do. */
	cropPicture: Schema.optional(Schema.NullOr(Schema.String)),
	/**
	 * the system clipboard doesn't hold the canvas's last copy yet (its write is pending or was
	 * refused): text pasted now is older than that copy, so a paste brings back the canvas's own
	 */
	clipboardBehind: Schema.optional(Schema.Boolean),
	/** a paste asked for from a menu: what the app read from the clipboard, put where Mod+V would put it */
	paste: Schema.optional(Schema.NullOr(PasteAsk)),
	/** top-level frames an agent is drawing: outlined in the agent's color, titled "Generating" */
	generating: Schema.optional(Schema.Array(Schema.String)),
	/** top-level layers an agent proposed that wait for review: each outlined, with Keep and Discard on it */
	proposals: Schema.optional(Schema.Array(Schema.String)),
	/** a layer to measure the selection against, as inspect does on hover: its frame, or a sibling. A phone has no hover, so it names one */
	measureTo: Schema.optional(Schema.NullOr(Schema.String)),
	/** layers outlined by what happened to them, such as two versions compared: new, changed or gone; or as what was looked for, and the one of them gone to (`here`) */
	marks: Schema.optional(
		Schema.Array(
			Schema.Struct({
				id: Schema.String,
				tone: Schema.Literals(["added", "changed", "removed", "found", "here"]),
			}),
		),
	),
	/** report `MovedPointer` for presence */
	reportPointer: Schema.optional(Schema.Boolean),
	/** prefix for the ids of new shapes */
	idPrefix: Schema.optional(Schema.String),
	/**
	 * Draw shapes, connectors and ink by hand (true) or clean (false): a whiteboard's look. Left out,
	 * shapes draw as a design tool's boxes.
	 */
	sketch: Schema.optional(Schema.Boolean),
	/** the picture the image tool places, at its natural size */
	/** `uploading`: `src` is a local preview the app is storing; the layer placed waits for `storeImages` */
	image: Schema.optional(
		Schema.NullOr(
			Schema.Struct({
				src: Schema.String,
				w: Schema.Finite,
				h: Schema.Finite,
				uploading: Schema.optional(Schema.Boolean),
			}),
		),
	),
	/**
	 * The app stores pictures dropped and pasted (`RequestedUpload`): each shows from a local preview
	 * until `storeImages` puts its address in. Without it, a picture is read into the scene whole.
	 */
	uploads: Schema.optional(Schema.Boolean),
	/**
	 * The most of the view, each way, a picture dropped or pasted takes: a larger one is brought
	 * down to fit, keeping its shape. 0.8 when left out; a whiteboard's are a third.
	 */
	pictureShare: Schema.optional(Schema.Finite),
	/** keep this world point in the middle of the view: following someone's cursor; with `w` and `h`, all of that area: following what they see */
	follow: Schema.optional(
		Schema.NullOr(
			Schema.Struct({
				x: Schema.Finite,
				y: Schema.Finite,
				w: Schema.optional(Schema.Finite),
				h: Schema.optional(Schema.Finite),
			}),
		),
	),
	agentId: Schema.optional(Schema.String),
	/** a bar over text being edited: family, size, bold, italic, underline, alignment, color; on unless `sketch` is set */
	textBar: Schema.optional(Schema.Boolean),
})
export type CanvasViewportProps = typeof CanvasViewportProps.Type

// --- gestures -------------------------------------------------------------------------------------

const P = /* @__PURE__ */ Schema.Struct({ x: Schema.Finite, y: Schema.Finite })
const B = /* @__PURE__ */ Schema.Struct({
	x: Schema.Finite,
	y: Schema.Finite,
	w: Schema.Finite,
	h: Schema.Finite,
})
/** which end of a connector */
const ConnectorEnd = /* @__PURE__ */ Schema.Literals(["from", "to"])
const GuideS = /* @__PURE__ */ Schema.Struct({
	axis: Schema.Literals(["x", "y"]),
	at: Schema.Finite,
	from: Schema.Finite,
	to: Schema.Finite,
})
const GapS = /* @__PURE__ */ Schema.Struct({
	axis: Schema.Literals(["x", "y"]),
	at: Schema.Finite,
	from: Schema.Finite,
	to: Schema.Finite,
	size: Schema.Finite,
})
/** a distance from the dragged box to what's nearest it, measured while it moves */
const HintS = GapS
/** The hand a pointer presses with: the DOM says it, and how far the press reaches follows it. */
export const PointerKind = /* @__PURE__ */ Schema.Literals(["mouse", "pen", "touch"])
export type PointerKind = typeof PointerKind.Type

/** The keys that change a drag as it goes. */
const MODIFIER_KEYS: ReadonlySet<string> = new Set(["Shift", "Alt", "Meta", "Control"])
/** The drags that read those keys on every move. */
const KEYED_DRAGS: ReadonlySet<string> = new Set([
	"Moving",
	"Resizing",
	"Rotating",
	"Creating",
	"Pointing",
	"Ending",
	"Spacing",
])

/**
 * A modifier pressed or let go mid-drag changes the gesture now, not at the next move: the drag is
 * told again where the pointer rests, with the keys as they are. The DOM says the keys; no pointer
 * move is made up for them.
 */
function toldAgain(
	props: CanvasViewportProps,
	m: CanvasViewportModel,
	pointer: NonNullable<CanvasViewportModel["pointer"]>,
	keys: { readonly shift: boolean; readonly alt: boolean; readonly mod: boolean },
): Result {
	const { at, by } = pointer
	const on = toScreen(m.camera, at)
	return reduce(props, m, CanvasViewportMessage.MovedPointer({ x: on.x, y: on.y, by, ...keys }))
}

export const Gesture = /* @__PURE__ */ Schema.Union([
	Schema.TaggedStruct("Idle", {}),
	Schema.TaggedStruct("Panning", { last: P }),
	/** pressed on a shape; becomes a move past a few pixels */
	Schema.TaggedStruct("Moving", {
		ids: Schema.Array(Schema.String),
		start: P,
		current: P,
		started: Schema.Boolean,
		duplicate: Schema.Boolean,
		dx: Schema.Finite,
		dy: Schema.Finite,
		guides: Schema.Array(GuideS),
		gaps: Schema.Array(GapS),
		hints: Schema.Array(HintS),
		/** a click on a selected shape narrows a multi-selection to it on release */
		pick: Schema.NullOr(Schema.String),
		/** the second press of a double that began a carry: what it opens when it comes to rest */
		twin: Schema.optional(Schema.String),
		drop: Schema.NullOr(Schema.String),
		/** where the layers go in their auto-layout frame, while the pointer is inside it */
		slot: Schema.NullOr(FlowSlot),
	}),
	Schema.TaggedStruct("Resizing", {
		ids: Schema.Array(Schema.String),
		handle: HandleName,
		start: P,
		from: B,
		to: B,
		guides: Schema.Array(GuideS),
		gaps: Schema.Array(GapS),
		hints: Schema.Array(HintS),
	}),
	/**
	 * turning the selection about `origin`: one layer from its own `from` angle to `angle`; several
	 * together by `angle - from` (from 0), about the middle of `bounds`, their box when it began
	 */
	Schema.TaggedStruct("Rotating", {
		ids: Schema.Array(Schema.String),
		origin: P,
		startAngle: Schema.Finite,
		from: Schema.Finite,
		angle: Schema.Finite,
		bounds: B,
	}),
	Schema.TaggedStruct("Marquee", {
		start: P,
		current: P,
		base: Schema.Array(Schema.String),
		scope: Schema.NullOr(Schema.String),
		/** let go in place: the container the press began on is picked, or the locked shape offers its unlock */
		onRest: Schema.NullOr(
			Schema.Union([
				Schema.TaggedStruct("Pick", { id: Schema.String }),
				Schema.TaggedStruct("Unlock", { id: Schema.String }),
			]),
		),
	}),
	/** a shape on the draw: `centred` while Alt makes the pressed point its middle, not its corner */
	Schema.TaggedStruct("Creating", {
		kind: ShapeKind,
		start: P,
		current: P,
		centred: Schema.Boolean,
		from: Schema.NullOr(Hold),
		to: Schema.NullOr(Hold),
	}),
	/**
	 * a line or an arrow put down point by point: where it starts and the shape it starts on, the
	 * points pressed since and the shape the last of them is on, and where the next would go (`to`:
	 * the shape under it)
	 */
	Schema.TaggedStruct("Pointing", {
		kind: Schema.Literals(["line", "arrow"]),
		start: P,
		from: Schema.NullOr(Hold),
		points: Schema.Array(P),
		on: Schema.NullOr(Hold),
		current: P,
		to: Schema.NullOr(Hold),
	}),
	/** `pressures`: how hard a stylus pressed at each point, while it says so */
	Schema.TaggedStruct("Drawing", {
		points: Schema.Array(Schema.Tuple([Schema.Finite, Schema.Finite])),
		pressures: Schema.optional(Schema.Array(Schema.Finite)),
	}),
	/** the pen tool's path so far, in world units: a press adds a node, a drag pulls out its curve */
	Schema.TaggedStruct("Penning", { nodes: Schema.Array(PathNode), dragging: Schema.Boolean }),
	/**
	 * a path's nodes open for editing: `active` is the node last pressed, for Delete; `drag` is a node
	 * or handle on the move, with the nodes as they now are, in the shape's own units
	 */
	Schema.TaggedStruct("PathEditing", {
		id: Schema.String,
		active: Schema.NullOr(Schema.Finite),
		drag: Schema.NullOr(
			Schema.Struct({
				node: Schema.Finite,
				part: Schema.Literals(["node", "in", "out"]),
				nodes: Schema.Array(PathNode),
				moved: Schema.Boolean,
			}),
		),
	}),
	Schema.TaggedStruct("Erasing", {
		ids: Schema.Array(Schema.String),
		/** by a finger, which reaches further than a mouse */
		by: Schema.optional(PointerKind),
	}),
	Schema.TaggedStruct("Linking", {
		from: Schema.String,
		current: P,
		to: Schema.NullOr(Schema.String),
	}),
	/** one end of the connector `id` on the move: where it is, and the hold it would have on a shape there */
	Schema.TaggedStruct("Ending", {
		id: Schema.String,
		end: ConnectorEnd,
		current: P,
		onto: Schema.NullOr(Hold),
	}),
	/** a line open for its points to be changed: those picked, and what the pointer has hold of */
	/** a picture open for cropping, and what of it is being dragged */
	Schema.TaggedStruct("Cropping", { id: Schema.String, drag: Schema.NullOr(CropDrag) }),
	Schema.TaggedStruct("LineEditing", {
		id: Schema.String,
		picked: Schema.Array(Schema.Finite),
		drag: Schema.NullOr(LineDrag),
	}),
	/** steps of a flowchart coming out of one side of a shape, one for each press of the arrow key: made when Mod is let go */
	Schema.TaggedStruct("Growing", {
		from: Schema.String,
		side: Schema.Literals(["e", "s", "w", "n"]),
		count: Schema.Int,
	}),
	/** a new point pulled out of a picked line, which is not open */
	Schema.TaggedStruct("Bending", { id: Schema.String, drag: LineDrag }),
	Schema.TaggedStruct("Lasering", {
		points: Schema.Array(Schema.Tuple([Schema.Finite, Schema.Finite])),
	}),
	/** a ruler guide on the move: `index` -1 for a new one; `off` once it's back over its ruler */
	/** an auto-layout frame's gap or padding on the drag */
	Schema.TaggedStruct("Spacing", {
		id: Schema.String,
		handle: Schema.Literals(["gap", "pad-top", "pad-right", "pad-bottom", "pad-left"]),
		start: P,
		from: Schema.Finite,
		value: Schema.Finite,
		sides: Schema.Literals(["one", "pair", "all"]),
		hit: Schema.NullOr(Schema.Finite),
	}),
	Schema.TaggedStruct("Guiding", {
		axis: Schema.Literals(["x", "y"]),
		index: Schema.Finite,
		at: Schema.Finite,
		off: Schema.Boolean,
	}),
])
export type Gesture = typeof Gesture.Type
export const idle: Gesture = { _tag: "Idle" }

export const CanvasViewportModel = /* @__PURE__ */ Schema.Struct({
	camera: Camera,
	size: Schema.Struct({ w: Schema.Finite, h: Schema.Finite }),
	gesture: Gesture,
	/** where the pointer last was on the canvas, in the world, and the hand it presses with */
	pointer: Schema.NullOr(Schema.Struct({ at: P, by: PointerKind })),
	/** the shape the pointer is over, as a click would pick it */
	hover: Schema.NullOr(Schema.String),
	space: Schema.Boolean,
	alt: Schema.Boolean,
	/** the container entered with Enter or a double-click; clicks pick its children */
	scope: Schema.NullOr(Schema.String),
	/** the text or note being edited, and what it says so far */
	editing: Schema.NullOr(Schema.String),
	draft: Schema.String,
	/** a press on the text bar: the blur it causes keeps the text open */
	holdDraft: Schema.Boolean,
	/** how many letters reached the canvas, not the field, since the words opened: typed before the field took the caret */
	lead: Schema.optional(Schema.Finite),
	/** the last `reveal` acted on, and one waiting for the first measure */
	revealed: Schema.NullOr(Schema.String),
	/** the last `show` acted on */
	shown: Schema.optional(Schema.NullOr(Schema.String)),
	pendingReveal: Schema.NullOr(Schema.String),
	/** the laser's fading trail, kept briefly after release */
	trail: Schema.Array(Schema.Tuple([Schema.Finite, Schema.Finite])),
	nonce: Schema.String,
	counter: Schema.Finite,
	/** a locked shape of a whiteboard just pressed: it offers to unlock it, until the next press or key */
	unlocking: Schema.optional(Schema.NullOr(Schema.String)),
	/** where the menu was opened, in world units, until the next press or key: its Paste goes there */
	menuAt: Schema.optional(Schema.NullOr(P)),
	/**
	 * a resize or spacing drag just dropped: the layers as it left them, drawn until the app's shapes
	 * change (a server may answer a moment after the drop; without this they'd flash back), and let go
	 * after a few seconds if they never do, as when the save is refused
	 */
	dropped: Schema.optional(
		Schema.NullOr(Schema.Struct({ shapes: Schema.Array(Shape), was: Schema.Array(Shape) })),
	),
})
export type CanvasViewportModel = typeof CanvasViewportModel.Type

const Modifiers = { shift: Schema.Boolean, alt: Schema.Boolean, mod: Schema.Boolean }

export const CanvasViewportMessage = /* @__PURE__ */ UiSchema.TaggedEnum({
	/** the screen point is all the DOM says: what it lands on is the scene's to say (`aim`) */
	PressedPointer: {
		x: Schema.Finite,
		y: Schema.Finite,
		button: Schema.Finite,
		clicks: Schema.Finite,
		/** by a mouse or a stylus, or by a finger, which reaches further and hovers differently */
		by: PointerKind,
		/** by a stylus, and how hard, 0 to 1, where it says */
		pressure: Schema.optional(Schema.Finite),
		...Modifiers,
	},
	MovedPointer: {
		x: Schema.Finite,
		y: Schema.Finite,
		by: PointerKind,
		pressure: Schema.optional(Schema.Finite),
		...Modifiers,
	},
	ReleasedPointer: {
		x: Schema.Finite,
		y: Schema.Finite,
		...Modifiers,
	},
	CancelledPointer: {},
	LeftViewport: {},
	ScrolledWheel: {
		x: Schema.Finite,
		y: Schema.Finite,
		dx: Schema.Finite,
		dy: Schema.Finite,
		zoom: Schema.Boolean,
	},
	/** two fingers pinched about (x, y) by `scale` and moved their middle by (dx, dy), screen pixels */
	PinchedViewport: {
		x: Schema.Finite,
		y: Schema.Finite,
		scale: Schema.Finite,
		dx: Schema.Finite,
		dy: Schema.Finite,
	},
	MeasuredViewport: { w: Schema.Finite, h: Schema.Finite },
	PressedKey: { key: Schema.String, repeat: Schema.Boolean, ...Modifiers },
	ReleasedKey: { key: Schema.String, ...Modifiers },
	/** the window lost the keyboard: the keys held down are let go, as a person would have let them go */
	BlurredWindow: {},
	ChangedReveal: { reveal: Schema.String },
	ChangedShow: { show: Schema.String },
	AskedLineEdit: { id: Schema.String },
	AskedCrop: { id: Schema.String },
	ChangedFollow: {
		x: Schema.Finite,
		y: Schema.Finite,
		w: Schema.optional(Schema.Finite),
		h: Schema.optional(Schema.Finite),
	},
	FadedTrail: {},
	UpdatedDraft: { text: Schema.String },
	FinishedDraft: {},
	/** Typing in `id` paused on `text`: the words so far are kept, the caret staying in them. */
	PausedDraft: { id: Schema.String, text: Schema.String },
	PressedDraftKey: { key: Schema.String, mod: Schema.Boolean },
	PressedTextBar: {},
	PickedTextFormat: { action: TextFormatAction },
	ClickedZoomOut: {},
	ClickedZoomIn: {},
	PickedZoom: { value: Schema.String },
	/** Unlock, offered at a locked shape that was pressed */
	ClickedUnlock: { id: Schema.String },
	ClickedPin: { id: Schema.String },
	/**
	 * an image dropped at (x, y) on the viewport, or pasted (`at` false: in the middle of the view), read
	 * into an address; `index` spreads several out
	 */
	/** `preview`: `src` is a local preview the app stores (`uploads`), of a file `size` bytes of `type` */
	DroppedImage: {
		name: Schema.String,
		src: Schema.String,
		w: Schema.Finite,
		h: Schema.Finite,
		x: Schema.Finite,
		y: Schema.Finite,
		at: Schema.Boolean,
		index: Schema.Finite,
		preview: Schema.optional(Schema.Struct({ size: Schema.Finite, type: Schema.String })),
	},
	/** a drop held on screen waited long enough for the app's shapes */
	LetGoOfDrop: {},
	/** a file that is no picture let go over a whiteboard: the app reads it */
	DroppedFile: { uri: Schema.String, x: Schema.Finite, y: Schema.Finite },
	/** Mod+V found layers on the system clipboard (`readPaste` in Clipboard.ts) */
	/** layers from `outside` a canvas land in the middle of the view, or where they were dropped (`x`, `y` on screen) */
	PastedLayers: {
		shapes: Schema.Array(Shape),
		outside: Schema.optional(Schema.Boolean),
		source: Schema.optional(PasteSource),
		x: Schema.optional(Schema.Finite),
		y: Schema.optional(Schema.Finite),
	},
	/** Mod+V found text and no layers: it becomes a text layer in the middle of the view */
	PastedText: { text: Schema.String },
	/** a right-click, or a long press, at (x, y) on the canvas: what it's over joins the selection the menu acts on */
	/** `held`: a long press, whose finger is still down: what its press began (a move, a marquee) stops */
	OpenedMenu: {
		x: Schema.Finite,
		y: Schema.Finite,
		mod: Schema.Boolean,
		held: Schema.optional(Schema.Boolean),
	},
	/** a paste asked for from a menu (`paste`) */
	AskedPaste: { what: PasteAsk.fields.what, menu: PasteAsk.fields.menu },
	/** Keep or Discard on a proposed layer */
	ReviewedProposal: { id: Schema.String, keep: Schema.Boolean },
	PressedMinimap: { x: Schema.Finite, y: Schema.Finite },
	/** for agents: select shapes by id */
	PickedShapes: { ids: Schema.Array(Schema.String) },
	/** for agents: run a command on the selection */
	PickedCommand: { command: CanvasCommand },
	/** for agents: add a shape */
	AddedShape: {
		kind: Schema.String,
		x: Schema.Finite,
		y: Schema.Finite,
		w: Schema.Finite,
		h: Schema.Finite,
		text: Schema.optional(Schema.String),
		parent: Schema.optional(Schema.String),
	},
	/** for agents: move the selection */
	NudgedSelection: { dx: Schema.Finite, dy: Schema.Finite },
})
export type CanvasViewportMessage = typeof CanvasViewportMessage.Type

export const CanvasViewportEvents = /* @__PURE__ */ UiSchema.TaggedEnum({
	/** select these shapes, in order (empty clears) */
	RequestedSelect: { ids: Schema.Array(Schema.String) },
	/** apply these changes as one undo step; edits sharing a `group` (a burst of nudges) may merge */
	RequestedChange: {
		changes: Schema.Array(CanvasChangeSchema),
		group: Schema.optional(Schema.String),
	},
	RequestedCommand: { command: CanvasCommand },
	RequestedTool: { tool: CanvasTool },
	/** a whiteboard was pressed with a stylus, with `penMode` not yet said either way */
	UsedPen: {},
	RequestedUndo: {},
	RequestedRedo: {},
	/** with `gridChoice`: the grid shown or taken away, from the zoom menu or Mod+' */
	RequestedGrid: { shown: Schema.Boolean },
	/** with `snapChoice`: snapping to other shapes turned on or off, by Alt+S */
	RequestedSnap: { on: Schema.Boolean },
	/** Mod+C: keep these shapes to paste; the app holds the clipboard (`copyShapes` in Editor.ts) */
	RequestedCopy: { ids: Schema.Array(Schema.String) },
	/** Mod+X: copy these shapes, then delete them */
	RequestedCut: { ids: Schema.Array(Schema.String) },
	/** a file let go over a whiteboard, held at `uri`, at `x` and `y` on the canvas's screen */
	RequestedFile: { uri: Schema.String, x: Schema.Finite, y: Schema.Finite },
	/** Mod+V: paste what was copied (`pasteCanvas` in Editor.ts); `shapes` when they came from the system clipboard */
	/** `source` names where layers from outside came from, for an import note */
	/** `at`, on a whiteboard: the middle of what is pasted goes there, in the frame `into` (`pasteCanvas`) */
	RequestedPaste: {
		shapes: Schema.optional(Schema.Array(Shape)),
		source: Schema.optional(PasteSource),
		at: Schema.optional(
			Schema.Struct({ x: Schema.Finite, y: Schema.Finite, into: Schema.NullOr(Schema.String) }),
		),
	},
	/** start a comment thread at a world point, on the shape there if any */
	RequestedComment: { x: Schema.Finite, y: Schema.Finite, shape: Schema.NullOr(Schema.String) },
	RequestedOpenPin: { id: Schema.String },
	/** link a prototype hotspot to a frame */
	RequestedLink: { from: Schema.String, to: Schema.String },
	/** where the pointer is, for presence, and whether it draws with the laser; only with `reportPointer` */
	MovedPointer: { x: Schema.Finite, y: Schema.Finite, laser: Schema.Boolean },
	LeftPointer: {},
	/** the part of the canvas in view changed, for presence: moved here, by `follow`, or by the viewport's own size; only with `reportPointer` */
	ShowedView: { view: B, by: Schema.Literals(["person", "follow", "size"]) },
	/** the camera settled after a pan or zoom */
	RequestedMoveCamera: { camera: Camera },
	/** the ruler guides after one was added, moved or deleted */
	RequestedGuides: { guides: Schema.Array(RulerGuide) },
	/** keep or discard one layer an agent proposed */
	RequestedReview: { id: Schema.String, keep: Schema.Boolean },
	/** the shape being typed in was taken away by someone else: the words typed, never kept */
	LostDraft: { text: Schema.String },
	/** show the canvas's menu, for the layer at `target` or the page; a browser's right-click opens its own */
	RequestedMenu: { target: Schema.NullOr(Schema.String) },
	/**
	 * With `uploads`: a picture was dropped or pasted as layer `id`, drawn from the local `preview`.
	 * Store the file (fetch it from `preview`), then `storeImages` puts its address in, undo too.
	 */
	RequestedUpload: {
		id: Schema.String,
		name: Schema.String,
		size: Schema.Finite,
		type: Schema.String,
		preview: Schema.String,
	},
})
export type CanvasViewportEvents = typeof CanvasViewportEvents.Type
type ViewportEvent = CanvasViewportEvents

// --- rules --------------------------------------------------------------------------------------

export const canEdit = (props: CanvasViewportProps) =>
	(props.can ?? ["edit", "comment"]).includes("edit") && (props.mode ?? "design") !== "inspect"
export const canComment = (props: CanvasViewportProps) =>
	(props.can ?? ["edit", "comment"]).includes("comment")

/** The tool each shortcut picks, by the shortcut as `keyOf` writes it. */
export interface ToolKeys {
	readonly [shortcut: string]: CanvasTool
}
/** What each shortcut asks of the picked shapes. */
export interface CommandKeys {
	readonly [shortcut: string]: CanvasCommand
}
/** The edge each shortcut lines the picked shapes up on. */
export interface AlignKeys {
	readonly [shortcut: string]: AlignEdge
}

const sharedToolKeys: ToolKeys = {
	v: "select",
	h: "hand",
	f: "frame",
	r: "rect",
	o: "ellipse",
	l: "line",
	"shift+l": "arrow",
	t: "text",
	p: "pen",
	"shift+p": "highlighter",
	e: "eraser",
	c: "comment",
	k: "laser",
}
/** On a whiteboard the letters people know from drawing boards: A an arrow, D a diamond, N a note. S is for the stroke's colors. */
export const toolKeys: ToolKeys = {
	...sharedToolKeys,
	a: "arrow",
	d: "diamond",
	n: "sticky",
	x: "pen",
}
/** On a design canvas A is a frame, P the vector pen and Shift+P the pencil; a whiteboard has no vector pen. */
const designToolKeys: ToolKeys = {
	...sharedToolKeys,
	s: "sticky",
	a: "frame",
	p: "path",
	"shift+p": "pen",
}
const keysFor = (props: CanvasViewportProps) =>
	props.sketch === undefined ? designToolKeys : toolKeys
const isShapeKind = Schema.is(ShapeKind)
const editTools: ReadonlySet<CanvasTool> = new Set([
	"frame",
	"rect",
	"ellipse",
	"diamond",
	"image",
	"line",
	"arrow",
	"text",
	"sticky",
	"pen",
	"highlighter",
	"eraser",
	"path",
])
/** What the picked shapes' keys ask the app to do. */
export const commandKeys: CommandKeys = {
	backspace: "delete",
	delete: "delete",
	"mod+d": "duplicate",
	"mod+g": "group",
	"mod+shift+g": "ungroup",
	"mod+alt+g": "frame",
	"mod+]": "forward",
	"mod+[": "backward",
	"mod+alt+]": "front",
	"mod+alt+[": "back",
	"]": "front",
	"[": "back",
	// the same two, as another drawing tool has them
	"mod+shift+]": "front",
	"mod+shift+[": "back",
	"mod+shift+h": "hide",
	"mod+shift+l": "lock",
	"shift+h": "flip-x",
	"shift+v": "flip-y",
}
export const alignKeys: AlignKeys = {
	"alt+a": "left",
	"alt+d": "right",
	"alt+h": "hcenter",
	"alt+w": "top",
	"alt+s": "bottom",
	"alt+v": "vcenter",
	// the arrows align too, as another drawing tool has them (its Alt+H and Alt+V mean spacing, which is Alt+Shift here)
	"mod+shift+arrowleft": "left",
	"mod+shift+arrowright": "right",
	"mod+shift+arrowup": "top",
	"mod+shift+arrowdown": "bottom",
}
/** Tools that stay picked after use: drawing again shouldn't take a trip to the toolbar. */
const stickyTools: ReadonlySet<CanvasTool> = new Set([
	"hand",
	"pen",
	"highlighter",
	"eraser",
	"comment",
	"laser",
])

// --- update ---------------------------------------------------------------------------------------

/** A shape's paints that show, bottom first. */
export const visiblePaints = (paints: Shape["fills"]) =>
	(paints ?? []).filter((p) => p.visible !== false)

/**
 * The frames whose name can be read: no other frame covers the middle of the name's line (`line`).
 * Frames packed closer than a name would otherwise wear the next one's name
 * over their bottom edge; one that only grazes the top of the line leaves it. The ids in `keep` (the
 * selection) keep theirs.
 */
export const namedFrames = (
	frames: ReadonlyArray<Box & { readonly id: string; readonly line: Box }>,
	keep: ReadonlyArray<string> = [],
): ReadonlySet<string> => {
	const named = new Set<string>()
	for (const f of frames) {
		const { x, y, w, h } = f.line
		const covered = frames.some(
			(o) => o !== f && x < o.x + o.w && o.x < x + w && o.y < y + h && y < o.y + o.h,
		)
		if (!covered || keep.includes(f.id)) {
			named.add(f.id)
		}
	}
	return named
}

/** The world area a minimap shows: everything, with a margin. */
export const minimapFrame = (all: Box): Box => {
	const pad = Math.max(all.w, all.h) * 0.1
	return { x: all.x - pad, y: all.y - pad, w: all.w + pad * 2, h: all.h + pad * 2 }
}

const apart = (pair: readonly [Point, Point]) =>
	Math.hypot(pair[1].x - pair[0].x, pair[1].y - pair[0].y)

const middle = (pair: readonly [Point, Point]) => ({
	x: (pair[0].x + pair[1].x) / 2,
	y: (pair[0].y + pair[1].y) / 2,
})

/**
 * What two fingers did between two moments, as `PinchedViewport` takes it: how much further apart
 * they are (`scale`), where their middle is now, and how far it moved. Screen pixels.
 */
export const pinchBetween = (was: readonly [Point, Point], now: readonly [Point, Point]) => {
	const from = middle(was)
	const to = middle(now)
	// fingers that start on the same spot have no distance to scale by
	return {
		x: to.x,
		y: to.y,
		scale: apart(was) < 1 ? 1 : apart(now) / apart(was),
		dx: to.x - from.x,
		dy: to.y - from.y,
	}
}

export const SNAP_PX = 5
export const DRAG_PX = 3
/** how near the first node, in screen pixels, a press closes the pen's path */
export const PEN_CLOSE_PX = 8

/** The end of a connector each of its handles moves, by the handle's name. */
interface EndHandles {
	readonly [handle: string]: typeof ConnectorEnd.Type
}

/** The handles on a selected connector's two ends, and the end each moves. */
export const END_HANDLES: EndHandles = {
	"end-from": "from",
	"end-to": "to",
}

/**
 * A connector with one end moved to where the gesture has it: attached to the shape it is over, or
 * its own at that point. The other end stays as it is, and the connector's box follows both. Null
 * when the connector is gone.
 */
export const endChange = (
	index: SceneIndex,
	g: Extract<Gesture, { readonly _tag: "Ending" }>,
): CanvasChange | null => {
	const line = index.byId.get(g.id)
	if (line === undefined) {
		return null
	}
	const over = turnOver(index, line)
	const { x, y } = unturned(over, g.current)
	const moved = { x, y, ...g.onto }
	// a ring starts and ends at one point, which moves as one
	if (isLoop(line)) {
		return dragged(index, line, {
			what: { _tag: "Points", at: [0] },
			start: line.from === undefined ? g.current : turned(over, line.from),
			current: g.current,
			onto: null,
			moved: true,
		})
	}
	const via = connectorVia(line)
	const from = g.end === "from" ? moved : (line.from ?? { x: line.x, y: line.y })
	const to = g.end === "to" ? moved : (line.to ?? { x: line.x + line.w, y: line.y + line.h })
	// one that turns on its way can leave a shape and come back into it: it folds onto nothing
	if (via !== undefined) {
		return patch([{ id: line.id, patch: placeLine(from, to, via) }])
	}
	const [a, b] = endsApart(index, line, from, to, connectorEnds(index, line))
	return patch([{ id: line.id, patch: { from: a, to: b, ...boxFromPoints(a, b) } }])
}

/** How near its start a line's next point closes it, in screen pixels. */
export const LOOP_PX = 20

/** Whether the next point of a line put down point by point closes it on its start. */
export const closesLoop = (
	g: Extract<Gesture, { readonly _tag: "Pointing" }>,
	p: Point,
	zoom: number,
) =>
	g.kind === "line" &&
	g.points.length >= 2 &&
	Math.hypot(p.x - g.start.x, p.y - g.start.y) * zoom <= LOOP_PX

/** The change a line's drag makes: one end alone is moved as its handle moves it, so it never folds onto a shape. */
const lineChange = (index: SceneIndex, line: Shape, drag: LineDrag): CanvasChange => {
	const end = drag.what._tag === "Points" ? endHeld(line, drag.what.at) : null
	return (
		(end === null
			? null
			: endChange(index, {
					_tag: "Ending",
					id: line.id,
					end,
					current: drag.current,
					onto: drag.onto,
				})) ?? dragged(index, line, drag)
	)
}

/** What Alt draws from its middle: everything with a box. A line's ends and a text's start stay where they were pressed. */
const fromMiddle = (kind: string) => kind !== "line" && kind !== "arrow" && kind !== "text"

/** A place no shape on the board was placed at: this one, or the next down and to the right. */
const clearOf = (shapes: ReadonlyArray<Shape>, at: Point): Point =>
	shapes.some(
		(s) =>
			Math.abs(s.y + s.h / 2 - at.y) < 10 &&
			// a text starts where it was placed, and grows from there
			Math.abs((s.kind === "text" ? s.x : s.x + s.w / 2) - at.x) < 10,
	)
		? clearOf(shapes, { x: at.x + 20, y: at.y + 20 })
		: at

/** The box of the shape on the draw: from corner to corner, or about the pressed point. */
export const creatingBox = (g: Extract<Gesture, { readonly _tag: "Creating" }>): Box =>
	boxFromPoints(
		g.centred ? { x: 2 * g.start.x - g.current.x, y: 2 * g.start.y - g.current.y } : g.start,
		g.current,
	)

const laserPoint = (p: Point): [number, number] => [p.x, p.y]

/** Where the ends of a line on the draw are, as it will be once let go. */
export const creatingEnds = (
	index: SceneIndex,
	g: Extract<Gesture, { readonly _tag: "Creating" }>,
): readonly [Point, Point] => {
	const line = { ...LOOSE, ...boxFromPoints(g.start, g.current) }
	const [from, to] = endsApart(index, line, { ...g.start, ...g.from }, { ...g.current, ...g.to })
	return connectorEnds(index, { ...line, from, to })
}

type End = NonNullable<Shape["from"]>

/** A line being put down: in nothing yet, so its places are the board's. */
const LOOSE = { id: "", kind: "line", x: 0, y: 0, w: 0, h: 0 } as const

/**
 * A connector's two ends, kept from folding onto one shape. An end that is its own and lies inside
 * the shape the other end is attached to would leave a line from that shape's side to its inside,
 * and none at all at its middle: there the attached end is let go, at the point it was `drawn` at
 * (or, for one not drawn yet, where it was put), so the line is a plain one between two points.
 */
export const endsApart = (
	index: SceneIndex,
	line: Placed,
	from: End,
	to: End,
	drawn?: readonly [Point, Point],
): readonly [End, End] => {
	const inside = (free: End, held: End) => {
		const on =
			free.shape === undefined && held.shape !== undefined ? index.byId.get(held.shape) : undefined
		if (on === undefined) {
			return false
		}
		// as the line has it: the free end is a place of the line's own
		const shape = beside(index, line)(on)
		return containsPoint(shape, rotatePoint(free, center(shape), -(shape.rotation ?? 0)))
	}
	if (inside(to, from)) {
		return [drawn === undefined ? { x: from.x, y: from.y } : whole(drawn[0]), to]
	}
	if (inside(from, to)) {
		return [from, drawn === undefined ? { x: to.x, y: to.y } : whole(drawn[1])]
	}
	return [from, to]
}

/**
 * Where the keyboard's focus is, as the canvas sees it: in the canvas itself, on a panel of the
 * region an app marked around the canvas (`data-canvas-keys`), on nothing at all (the page just
 * opened, or what had focus is gone), on nothing while a dialog, a menu or a list is open over the
 * page (`covered`: the keys are that one's own), or somewhere else on the page.
 */
export type KeyFocus = "canvas" | "panel" | "nothing" | "covered" | "elsewhere"

/**
 * Whether a key pressed reaches the canvas. With focus in it, or on one of its panels: yes. With
 * focus on nothing, in an app that marked the canvas's region the page is the canvas's, so yes: a
 * tool's key works on a page just opened, before the pointer has moved. Otherwise only while the
 * pointer is over the canvas; and never while it is covered, wherever the pointer rests.
 */
export const keysReach = (at: {
	readonly focus: KeyFocus
	readonly hovered: boolean
	readonly marked: boolean
}): boolean =>
	at.focus !== "covered" &&
	(at.focus === "canvas" ||
		at.focus === "panel" ||
		(at.focus === "nothing" && at.marked) ||
		at.hovered)

/** The keys that work a focused button, menu or list, or move between them. */
export const worksControl = (key: string) =>
	key === " " ||
	key === "Enter" ||
	key === "Tab" ||
	key.startsWith("Arrow") ||
	key === "Home" ||
	key === "End"

/**
 * Whether a control that lies on the canvas (its zoom buttons, the bar over some words) keeps a key
 * pressed on it. A menu or a list keeps them all; a button only those that work it, so a shortcut
 * still works after a press of one, and Escape puts the tool away. Space is the hand's, unless the
 * button was reached by the keyboard (`pressesControl`).
 */
export const controlKeeps = (key: string, on: "button" | "overlay"): boolean =>
	key !== " " && (on === "overlay" || worksControl(key))

/** A world point on the pixel grid: everything drawn lands on whole pixels. */
export const whole = (p: Point): Point => ({ x: Math.round(p.x), y: Math.round(p.y) })

const snapTargets = (
	index: SceneIndex,
	ids: ReadonlyArray<string>,
	view: Box,
): ReadonlyArray<Box> => {
	const moving = new Set(ids.flatMap((id) => [id, ...descendantsOf(index, id).map((d) => d.id)]))
	const parents = new Set(ids.map((id) => index.byId.get(id)?.parent ?? null))
	const out: Array<Box> = []
	for (const parent of parents) {
		for (const s of index.children.get(parent) ?? []) {
			if (moving.has(s.id) || isHidden(index, s)) {
				continue
			}
			const b = boundsOf(index, s)
			if (intersects(b, view)) {
				out.push(b)
			}
		}
		if (parent !== null) {
			const p = index.byId.get(parent)
			if (p !== undefined) {
				out.push(boundsOf(index, p))
			}
		}
	}
	return out
}

/** The lines a move or resize snaps to: the ruler guides, and the layout grids of the frames it's in or dropping into. */
const snapLines = (
	index: SceneIndex,
	props: CanvasViewportProps,
	frames: ReadonlyArray<string | null>,
): ReadonlyArray<SnapLine> => {
	const guides = props.guides ?? []
	if (props.layoutGrids === false) {
		return guides
	}
	const grids = [...new Set(frames)].flatMap((id) => {
		const f = id === null ? undefined : index.byId.get(id)
		return f?.grids === undefined || (seen(index, f).rotation ?? 0) !== 0
			? []
			: gridSnapLines(f, f.grids)
	})
	return grids.length === 0 ? guides : [...guides, ...grids]
}

/** The board under a world point, ignoring the moving shapes: where a drop lands. */
const boardAt = (index: SceneIndex, point: Point, moving: ReadonlySet<string>) => {
	const boards = (index.children.get(null) ?? []).filter(
		(s) => isBoard(s) && s.componentSet !== true && !moving.has(s.id) && !isHidden(index, s),
	)
	for (const board of boards.toReversed()) {
		if (containsPoint(board, local(index, board, point))) {
			return board.id
		}
	}
	return null
}

/**
 * On a whiteboard, what a frame drawn at `area` takes in: the page's own shapes whose middle lies
 * inside it, in paint order. Not another frame, and not a locked shape, which nothing moves.
 */
const framedBy = (index: SceneIndex, area: Box): ReadonlyArray<string> =>
	(index.children.get(null) ?? [])
		.filter(
			(s) => !isBoard(s) && !isLocked(index, s) && containsPoint(area, center(boundsOf(index, s))),
		)
		.map((s) => s.id)

const isHandle = /* @__PURE__ */ Schema.is(HandleName)

/** How much is left to see of a shape the eraser has crossed, until it is let go. */
const ERASED = 0.2

/** How far apart a quick stroke is looked at, in screen pixels: no more than a line is found from. */
const STROKE_STEP = 4
/** What the pointer went over on its way from `a` to `b`, short of `b`: a quick one is seen at places far apart, each as the eraser takes it there. */
const crossed = (
	index: SceneIndex,
	a: Point,
	b: Point,
	zoom: number,
	by: PointerKind = "mouse",
): ReadonlyArray<string | null> => {
	const steps = Math.min(200, Math.ceil((Math.hypot(b.x - a.x, b.y - a.y) * zoom) / STROKE_STEP))
	// the world of the stroke as a camera shows it: the points are the world's, and `aim` reads the screen
	const camera: Camera = { x: 0, y: 0, zoom }
	return Array.from({ length: Math.max(0, steps - 1) }, (_, i) => {
		const t = (i + 1) / steps
		const on = aim(
			index,
			camera,
			toScreen(camera, { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }),
			{
				tool: "eraser",
				fine: by !== "touch",
				selection: [],
				scope: null,
				deep: true,
				sketch: true,
				edit: true,
				double: false,
				shift: false,
				handles: null,
			},
		)
		return on._tag === "Shape" ? on.id : null
	})
}
const erasable = (index: SceneIndex, s: Shape) =>
	!isBoard(s) || (index.children.get(s.id) ?? []).length === 0

const anchorOf = (b: Box, handle: string, fromCenter: boolean): Point => {
	if (fromCenter) {
		return center(b)
	}
	return {
		x: handle.includes("w") ? b.x + b.w : handle.includes("e") ? b.x : b.x + b.w / 2,
		y: handle.includes("n") ? b.y + b.h : handle.includes("s") ? b.y : b.y + b.h / 2,
	}
}

/** Resizing one turned shape: work in its own axes, then keep the opposite handle where it was. */
const resizeTurned = (
	from: Box,
	rotation: number,
	handle: HandleName,
	dx: number,
	dy: number,
	options: { keepRatio: boolean; fromCenter: boolean },
): Box => {
	const local = rotatePoint({ x: dx, y: dy }, { x: 0, y: 0 }, -rotation)
	const next = resizeBox(from, handle, local.x, local.y, options)
	const before = rotatePoint(anchorOf(from, handle, options.fromCenter), center(from), rotation)
	const after = rotatePoint(anchorOf(next, handle, options.fromCenter), center(next), rotation)
	return { ...next, x: next.x + before.x - after.x, y: next.y + before.y - after.y }
}

export const defaultFont: TextStyle = {
	family: "Inter",
	size: 16,
	weight: 400,
	lineHeight: 1.4,
	letterSpacing: 0,
	align: "left",
}

/** A line as its words are written: the first on a whiteboard's line are in the board's own font and size, as any words on it are. */
export const withWordsFont = (props: CanvasViewportProps, line: Shape): Shape =>
	props.sketch === undefined || line.font !== undefined || (line.text ?? "") !== ""
		? line
		: {
				...line,
				font: {
					...defaultFont,
					lineHeight: 1.25,
					align: "center",
					size: props.drawStyle?.fontSize ?? 20,
					...(props.drawStyle?.font !== undefined && { family: props.drawStyle.font }),
				},
			}

const faded = (style: DrawStyle | undefined) =>
	style?.opacity !== undefined && style.opacity < 1 ? { opacity: style.opacity } : {}
/** a roughness other than the middle one, carried by the new shape */
const roughened = (style: DrawStyle | undefined) =>
	style?.roughness !== undefined && style.roughness !== 1 ? { roughness: style.roughness } : {}

/** A new shape from a creation drag, styled by the draw style or the design defaults. */
const newShape = (
	props: CanvasViewportProps,
	kind: ShapeKind,
	id: string,
	b: Box,
	extra: Partial<Shape> = {},
): Shape => {
	const style = props.drawStyle
	const name = nextName(props.shapes, kind)
	const base = { id, kind, name, parent: null, ...b }
	switch (kind) {
		case "frame":
			return { ...base, fills: [{ id: `${id}-f`, color: "#FFFFFF" }], clip: true, ...extra }
		case "rect":
		case "ellipse":
		case "diamond":
			return style === undefined
				? { ...base, fills: [{ id: `${id}-f`, color: "#D9D9D9" }], ...extra }
				: {
						...base,
						fills: style.fill === null ? [] : [{ id: `${id}-f`, color: style.fill }],
						strokes: [{ id: `${id}-s`, color: style.stroke }],
						strokeWidth: style.strokeWidth,
						dash: style.dash,
						radius: kind !== "ellipse" && style.edges !== "sharp" ? ROUND : 0,
						...roughened(style),
						...(style.fillStyle !== undefined &&
							style.fillStyle !== "solid" && { fillStyle: style.fillStyle }),
						...faded(style),
						...extra,
					}
		case "text":
			return {
				...base,
				...(extra.text !== undefined &&
					textName(extra.text) !== "" && { name: textName(extra.text) }),
				text: "",
				fills: [{ id: `${id}-f`, color: style?.stroke ?? defaultInk }],
				font: {
					...defaultFont,
					...(props.sketch !== undefined && { lineHeight: SKETCH_LEADING }),
					size: style?.fontSize ?? 16,
					...(style?.font !== undefined && { family: style.font }),
					...(style?.align !== undefined && { align: style.align }),
				},
				...faded(style),
				...extra,
			}
		case "sticky":
			return {
				...base,
				name: "Sticky",
				text: "",
				fills: [{ id: `${id}-f`, color: style?.sticky ?? defaultSticky }],
				font: {
					...defaultFont,
					size: style?.fontSize ?? 18,
					lineHeight: props.sketch === undefined ? 1.35 : SKETCH_LEADING,
					...(style?.font !== undefined && { family: style.font }),
				},
				...faded(style),
				...extra,
			}
		case "image":
			return { ...base, ...extra }
		default:
			return {
				...base,
				strokes: [{ id: `${id}-s`, color: style?.stroke ?? defaultInk }],
				strokeWidth: style?.strokeWidth ?? 2,
				dash: style?.dash ?? "solid",
				...(kind === "arrow" && style?.startHead !== undefined && { startHead: style.startHead }),
				...(kind === "arrow" && style?.endHead !== undefined && { endHead: style.endHead }),
				...((kind === "arrow" || kind === "line") && roughened(style)),
				...faded(style),
				...extra,
			}
	}
}

const sideEnd = (s: Shape, side: Side) => {
	// a turned shape has its sides elsewhere: the arrow finds the one that faces
	const fixed = SIDE_MIDDLE[side]
	return {
		x: s.x + s.w * fixed[0],
		y: s.y + s.h * fixed[1],
		shape: s.id,
		...((s.rotation ?? 0) === 0 && { fixed, mode: "orbit" as const }),
	}
}

/** The steps a flowchart grows, each a shape like the one it comes from with no words yet, and the arrow to it. */
export const grownSteps = (
	props: CanvasViewportProps,
	index: SceneIndex,
	g: Extract<Gesture, { readonly _tag: "Growing" }>,
	id: (n: number) => string,
): ReadonlyArray<Shape> => {
	const from = index.byId.get(g.from)
	if (from === undefined) {
		return []
	}
	const stroke = visiblePaints(from.strokes)[0]
	return stepsBeside(index, from, g.side, g.count).flatMap(({ x, y }, i) => {
		const step: Shape = {
			...from,
			id: id(i * 2),
			x,
			y,
			...(from.kind === "sticky" && { text: "" }),
		}
		const {
			points: _,
			x: ax,
			y: ay,
			w,
			h,
			...ends
		} = placeLine(sideEnd(from, g.side), sideEnd(step, opposite[g.side]))
		const arrow = newShape(
			props,
			"arrow",
			id(i * 2 + 1),
			{ x: ax, y: ay, w, h },
			{
				...ends,
				parent: from.parent ?? null,
				route: "elbow",
				...(stroke !== undefined && { strokes: [{ ...stroke, id: `${id(i * 2 + 1)}-s` }] }),
			},
		)
		return [step, arrow]
	})
}

/** A whiteboard's text begun at a point: empty, its first line across it, to hug what is typed. */
const textAt = (props: CanvasViewportProps, id: string, p: Point): Shape => {
	const shape = newShape(
		props,
		"text",
		id,
		{ x: Math.round(p.x), y: Math.round(p.y), w: 1, h: 1 },
		{ textBox: "hug" },
	)
	const { h } = fitText(shape)
	return { ...shape, y: Math.round(p.y - h / 2), h }
}

/** The widest a pasted text is before its lines wrap. */
const PASTED_W = 480

/** Words pasted on a whiteboard, in the middle of `p`: as wide as they are, and wrapped when that is too wide to read. */
const pastedText = (shape: Shape, p: Point): Shape => {
	const hug = fitText(shape)
	const fitted = hug.w <= PASTED_W ? hug : fitText({ ...shape, w: PASTED_W, textBox: "wrap" })
	return { ...fitted, x: Math.round(p.x - fitted.w / 2), y: Math.round(p.y - fitted.h / 2) }
}

export type Result = {
	readonly model: CanvasViewportModel
	readonly events: ReadonlyArray<ViewportEvent>
	readonly focusDraft?: boolean
	readonly fadeTrail?: boolean
}

const settleCamera = (model: CanvasViewportModel, camera: Camera): Result => ({
	model: { ...model, camera, pendingReveal: null },
	events: [CanvasViewportEvents.RequestedMoveCamera({ camera })],
})

/** A gesture that is more than a press: one that moves or draws what it began on. */
const pastAPress = (gesture: Gesture) =>
	gesture._tag !== "Idle" &&
	gesture._tag !== "Pointing" &&
	!(gesture._tag === "Moving" && !gesture.started)

export const reduce = (
	props: CanvasViewportProps,
	model: CanvasViewportModel,
	message: CanvasViewportMessage,
): Result => {
	// what the last press offered, or opened a menu for, goes with the next
	const left =
		(message._tag === "PressedPointer" || message._tag === "PressedKey") &&
		((model.unlocking ?? null) !== null || (model.menuAt ?? null) !== null)
	const stepped = step(props, left ? { ...model, unlocking: null, menuAt: null } : model, message)
	// a drag that began on a shape is not a pick to bring into view: what `show` asks is taken as done
	// as the drag ends, or the shape would be moved away from under the pointer that just let it go
	const result =
		message._tag === "ReleasedPointer" &&
		pastAPress(model.gesture) &&
		props.show !== undefined &&
		props.show !== null
			? { ...stepped, model: { ...stepped.model, shown: props.show } }
			: stepped
	if (
		message._tag === "PressedPointer" &&
		message.by === "pen" &&
		props.penMode === undefined &&
		props.sketch !== undefined
	) {
		return { ...result, events: [...result.events, CanvasViewportEvents.UsedPen()] }
	}
	// words opened or closed: no letters typed ahead of their field yet
	return result.model.editing === model.editing || result.model.lead === undefined
		? result
		: { ...result, model: { ...result.model, lead: undefined } }
}

/** On a whiteboard, where the pointer is while it is over the canvas: what is pasted goes there. */
const pointedAt = (props: CanvasViewportProps, m: CanvasViewportModel): Point | null =>
	props.sketch !== undefined &&
	m.pointer !== null &&
	containsPoint(visibleBounds(m.camera, m.size), m.pointer.at)
		? m.pointer.at
		: null

/** The same as a paste asks for it, with the frame there. */
const pasteUnder = (props: CanvasViewportProps, m: CanvasViewportModel) => {
	const p = pointedAt(props, m)
	return p === null
		? {}
		: { at: { x: p.x, y: p.y, into: boardAt(indexScene(props.shapes), p, new Set()) } }
}

/** A paste asked for with what it holds, as the same paste by Mod+V. */
const pastedFrom = (
	props: CanvasViewportProps,
	m: CanvasViewportModel,
	what: PasteAsk["what"],
): Result => {
	switch (what._tag) {
		case "Own":
			return { model: m, events: [CanvasViewportEvents.RequestedPaste(pasteUnder(props, m))] }
		case "Layers": {
			const { _tag: _, ...layers } = what
			return reduce(props, m, CanvasViewportMessage.PastedLayers(layers))
		}
		case "Text":
			return reduce(props, m, CanvasViewportMessage.PastedText({ text: what.text }))
		case "Picture": {
			const { _tag: _, ...picture } = what
			return reduce(
				props,
				m,
				CanvasViewportMessage.DroppedImage({ ...picture, x: 0, y: 0, at: false, index: 0 }),
			)
		}
	}
}

/**
 * The undo step the words of a text belong to: making it and typing in it are one, so Undo takes
 * back the text, not only its words and leaves an empty box.
 */
const wordsGroup = (id: string) => `words:${id}`

const requestSelect = (ids: ReadonlyArray<string>): ViewportEvent =>
	CanvasViewportEvents.RequestedSelect({ ids })

/** A shape picked alone that is seen turned, as it is seen: its handles turn with it. */
export const slantedAlone = (index: SceneIndex, shape: Shape | undefined): Shape | undefined => {
	const as = shape === undefined || isConnector(shape) ? undefined : seen(index, shape)
	return (as?.rotation ?? 0) === 0 ? undefined : as
}

/**
 * The handles drawn over what is picked, from the scene: the very ones the canvas draws, so what
 * is drawn is what a press takes. A line in hand has its points instead of a box's edges; a
 * picture being cropped, the sides of what shows; a frame that lays its layers out, its paddings
 * and gaps under them.
 */
export const handlesShown = (
	index: SceneIndex,
	camera: Camera,
	props: CanvasViewportProps,
	m: CanvasViewportModel,
): SelectionHandles | null => {
	const mode = props.mode ?? "design"
	const edit = canEdit(props)
	const gesture = m.gesture
	const locked = props.selection.some((id) => index.byId.get(id)?.locked === true)
	const showHandles =
		mode === "design" &&
		edit &&
		gesture._tag !== "Moving" &&
		gesture._tag !== "PathEditing" &&
		!locked
	const selection = topmost(index, props.selection).filter((id) => index.byId.has(id))
	const selectionShape = selection.length === 1 ? index.byId.get(selection[0] ?? "") : undefined
	const slanted = slantedAlone(index, selectionShape)
	const cropping = gesture._tag === "Cropping" ? index.byId.get(gesture.id) : undefined
	const turning = gesture._tag === "Rotating" && turnsTogether(index, gesture) ? gesture : null
	const selBox =
		turning !== null
			? turning.bounds
			: slanted !== undefined
				? box(slanted.x, slanted.y, slanted.w, slanted.h)
				: selectionBounds(index, selection)
	const selRotation = turning?.angle ?? slanted?.rotation ?? 0
	const singleConnector = selectionShape !== undefined && isConnector(selectionShape)
	const open = gesture._tag === "LineEditing" ? gesture : null
	const dragging = (open ?? (gesture._tag === "Bending" ? gesture : null))?.drag?.moved === true
	const able = edit && selectionShape !== undefined && !isLocked(index, selectionShape)
	const spacingFrame = (() => {
		if (
			mode !== "design" ||
			!edit ||
			selection.length !== 1 ||
			(gesture._tag !== "Idle" && gesture._tag !== "Spacing")
		) {
			return undefined
		}
		const f = index.byId.get(selection[0] ?? "")
		return f?.layout !== undefined && !isLocked(index, f) ? f : undefined
	})()
	// the middle of a run is pulled to bend it there: not a run too short to tell from its ends,
	// nor one whose middle has the line's words on it
	const bends: ReadonlyArray<{ readonly run: number; readonly at: Point }> = (() => {
		const s = selectionShape
		if (s === undefined || !singleConnector || !able || props.sketch === undefined || dragging) {
			return []
		}
		const shown = pointsShown(index, s)
		if (hasRuns(s)) {
			return elbowHandles(index, s).flatMap(({ run, length, hold }) =>
				length * camera.zoom < 32 ? [] : [{ run, at: toScreen(camera, hold) }],
			)
		}
		if (!hasPoints(s)) {
			return []
		}
		return middles(index, s).flatMap((at, run) => {
			const from = toScreen(camera, shown[run] ?? at)
			const to = toScreen(camera, shown[(run + 1) % shown.length] ?? at)
			return Math.hypot(to.x - from.x, to.y - from.y) < 32 ||
				(open === null && (s.text ?? "") !== "" && shown.length === 2)
				? []
				: [{ run, at: toScreen(camera, at) }]
		})
	})()
	const line: SelectionHandles["line"] = (() => {
		const s = selectionShape
		if (s === undefined || !singleConnector || !able) {
			return { points: [], mids: [], ends: null, span: 0 }
		}
		const span = selBox === null ? 0 : Math.max(selBox.w, selBox.h) * camera.zoom
		if (open !== null) {
			return {
				points: pointsShown(index, s).map((p) => toScreen(camera, p)),
				mids: bends,
				ends: null,
				span,
			}
		}
		const [a, b] = connectorEnds(index, s)
		const over = turnOver(index, s)
		const at = (p: Point) => toScreen(camera, turned(over, p))
		return { points: [], mids: bends, ends: [at(a), at(b)], span }
	})()
	const e = selBox === null ? null : handlePoints(camera, selBox, selRotation).e
	return {
		box:
			selBox !== null && gesture._tag !== "Marquee" && !singleConnector
				? {
						b: selBox,
						rotation: selRotation,
						resizable: showHandles,
						rotatable:
							showHandles &&
							cropping === undefined &&
							selection.some((id) => {
								const s = index.byId.get(id)
								return s !== undefined && !isConnector(s)
							}),
					}
				: null,
		link:
			mode === "prototype" &&
			props.selection.length === 1 &&
			gesture._tag === "Idle" &&
			!singleConnector &&
			e !== null
				? { x: e.x + 14, y: e.y }
				: null,
		spacing:
			spacingFrame === undefined
				? []
				: spacingZones(index, spacingFrame).map((z) => {
						const b = boxToScreen(camera, z.box)
						return {
							handle: z.handle,
							at: { x: b.x + b.w / 2, y: b.y + b.h / 2 },
							axis: spacingBar(spacingFrame, z.handle),
						}
					}),
		line,
	}
}

/** What a click there picks: a shape, or nothing. */
const pickOf = (on: Aim): string | null =>
	on._tag === "Shape" || on._tag === "Container" ? on.id : null

const step = (
	props: CanvasViewportProps,
	model: CanvasViewportModel,
	message: CanvasViewportMessage,
): Result => {
	const m = model
	const none: Result = { model: m, events: [] }
	const index = indexScene(props.shapes)
	const mode = props.mode ?? "design"
	const edit = canEdit(props)
	const change = (asked: ReadonlyArray<CanvasChange>, group?: string): ViewportEvent => {
		const changes = props.sketch === undefined ? asked : withLinesFramed(props.shapes, asked)
		return CanvasViewportEvents.RequestedChange(
			group === undefined ? { changes } : { changes, group },
		)
	}
	const idAt = (n: number) => `${props.idPrefix ?? "shape"}-${m.nonce.slice(0, 6)}-${m.counter + n}`
	/** The pen's path as a new layer, selected, and the pen back to the select tool; fewer than two nodes make nothing. */
	const finishPath = (nodes: ReadonlyArray<PathNode>, closed: boolean): Result => {
		const done = { ...m, gesture: idle }
		if (nodes.length < 2) {
			return { model: done, events: [] }
		}
		const placed = placePath({ nodes, closed })
		const id = idAt(0)
		const shape = newShape(
			props,
			"path",
			id,
			{ x: placed.x, y: placed.y, w: placed.w, h: placed.h },
			{
				path: placed.path,
				...(closed && { fills: [{ id: `${id}-f`, color: props.drawStyle?.fill ?? "#D9D9D9" }] }),
			},
		)
		const board = boardAt(index, { x: nodes[0]?.x ?? 0, y: nodes[0]?.y ?? 0 }, new Set())
		return {
			model: { ...done, counter: m.counter + 1 },
			events: [
				change(createIn(index, shape, board)),
				requestSelect([id]),
				CanvasViewportEvents.RequestedTool({ tool: "select" }),
			],
		}
	}
	/** The path being edited, when it's still there to edit: unturned, so its own units run with the page's. */
	const editablePath = (id: string) => {
		const s = index.byId.get(id)
		return s === undefined ||
			s.path === undefined ||
			!edit ||
			isLocked(index, s) ||
			(s.rotation ?? 0) !== 0 ||
			turnOver(index, s) !== null
			? undefined
			: { shape: s, path: s.path }
	}
	/** Edited nodes, in the shape's units, written back: the layer moves and grows to fit the new curve. */
	const commitPath = (
		e: { readonly shape: Shape; readonly path: VectorPath },
		nodes: ReadonlyArray<PathNode>,
	): ViewportEvent => {
		const placed = placePath({
			...e.path,
			nodes: nodes.map((n) => ({ ...n, x: n.x + e.shape.x, y: n.y + e.shape.y })),
		})
		return change(
			[
				patch([
					{
						id: e.shape.id,
						patch: { x: placed.x, y: placed.y, w: placed.w, h: placed.h, path: placed.path },
					},
				]),
			],
			`path:${e.shape.id}`,
		)
	}
	const startPathEdit = (id: string): Result =>
		editablePath(id) === undefined
			? none
			: {
					model: { ...m, gesture: { _tag: "PathEditing", id, active: null, drag: null } },
					events: [requestSelect([id])],
				}
	const world = (x: number, y: number) => toWorld(m.camera, { x, y })
	const view = visibleBounds(m.camera, m.size)
	/** The change that writes `text` into `shape`: none when it already says that. */
	const written = (shape: Shape, text: string): ReadonlyArray<CanvasViewportEvents> => {
		// the words typed in a text just made are one step with making it (`madeText`): one undo takes both
		const said = (changes: ReadonlyArray<CanvasChange>) => change(changes, wordsGroup(shape.id))
		// a frame's words are its name, shown over it: never empty
		if (shape.kind === "frame") {
			const name = text.trim()
			return name === "" || name === shape.name
				? []
				: [said([patch([{ id: shape.id, patch: { name } }])])]
		}
		if (text === (shape.text ?? "")) {
			return []
		}
		// a connector's label; a note grows to hold its lines, and shrinks back while it was sized by them
		if (isConnector(shape)) {
			const { font } = withWordsFont(props, shape)
			return [
				said([
					patch([
						{ id: shape.id, patch: { text: text.trim(), ...(font !== undefined && { font }) } },
					]),
				]),
			]
		}
		if (shape.kind === "sticky") {
			const needed = stickyHeight(shape, text)
			const h =
				shape.h === stickyHeight(shape, shape.text ?? "") ? needed : Math.max(shape.h, needed)
			return [said([patch([{ id: shape.id, patch: { text, h } }])])]
		}
		// a shape's words wrap to it, and it grows to hold them, as the scene settles (`fitLabels`)
		if (heldBy(index, shape) !== undefined) {
			return [said([patch([{ id: shape.id, patch: { text } }])])]
		}
		// a text layer's name follows what it says until it's renamed
		const name = namedByText(shape) && textName(text) !== "" ? { name: textName(text) } : {}
		// a whiteboard's text is fitted to its words the same way, hugging them or wrapping them
		if (shape.kind === "text" && props.sketch !== undefined) {
			return [
				said([patch([{ id: shape.id, patch: { text, textBox: textBoxOf(shape), ...name } }])]),
			]
		}
		const lines = text.split("\n")
		const fontSize = shape.font?.size ?? 16
		const lh = fontSize * (shape.font?.lineHeight ?? 1.4)
		// a text box grows to fit its lines; a note keeps its size
		const grow =
			shape.kind === "text"
				? {
						h: Math.ceil(Math.max(shape.h, lines.length * lh)),
						w: Math.ceil(Math.max(shape.w, ...lines.map((l) => l.length * fontSize * 0.56 + 4))),
					}
				: {}
		return [said([patch([{ id: shape.id, patch: { text, ...grow, ...name } }])])]
	}
	const finishDraft = (): Result => {
		if (m.editing === null) {
			return none
		}
		const shape = index.byId.get(m.editing)
		const next = { ...m, editing: null, draft: "", holdDraft: false }
		// SEEN (KIR-1270): a note removed by someone else while it was typed in took the words with
		// it, with no word. They are said, for the host to keep
		if (shape === undefined) {
			return {
				model: next,
				events: m.draft.trim() === "" ? [] : [CanvasViewportEvents.LostDraft({ text: m.draft })],
			}
		}
		const text = m.draft
		if (text.trim() === "" && shape.kind === "text") {
			return {
				model: next,
				events: [change([{ _tag: "Remove", ids: [shape.id] }]), requestSelect([])],
			}
		}
		return { model: next, events: written(shape, text) }
	}
	/** On a whiteboard, words started in a bare box, ellipse or diamond: centred, held by the shape. */
	const startLabel = (shape: Shape, labels: number, base: CanvasViewportModel): Result | null => {
		if (
			props.sketch === undefined ||
			!edit ||
			(shape.kind !== "rect" && shape.kind !== "ellipse" && shape.kind !== "diamond") ||
			labels > 0 ||
			isLocked(index, shape)
		) {
			return null
		}
		const id = idAt(0)
		const size = props.drawStyle?.fontSize ?? 20
		const lh = Math.ceil(size * SKETCH_LEADING)
		const label = newShape(
			props,
			"text",
			id,
			{
				x: shape.x + 8,
				y: Math.round(shape.y + shape.h / 2 - lh / 2),
				w: Math.max(20, shape.w - 16),
				h: lh,
			},
			{
				parent: shape.id,
				name: "Label",
				font: {
					...defaultFont,
					size,
					lineHeight: SKETCH_LEADING,
					align: "center",
					...(props.drawStyle?.font !== undefined && { family: props.drawStyle.font }),
				},
			},
		)
		return {
			model: { ...base, counter: m.counter + 1, editing: id, draft: "", gesture: idle },
			events: [change([create([label])], wordsGroup(id)), requestSelect([shape.id])],
			focusDraft: true,
		}
	}
	/**
	 * The hold an end of a line let go at `p` has: on the shape under it — the member itself, where
	 * the shape is in a frame or a group, so the end follows it — or on one it stops just short of;
	 * not on `other`, which its other end is on: an arrow from a shape to itself has no length. Mod
	 * leaves the end its own, and Alt keeps it at its place inside.
	 */
	const landing = (
		p: Point,
		mod: boolean,
		alt: boolean,
		other: string | null,
		fine = true,
	): Hold | null => {
		if (mod) {
			return null
		}
		const landed = aim(index, m.camera, toScreen(m.camera, p), {
			tool: props.tool ?? "select",
			fine,
			selection: [],
			scope: null,
			deep: false,
			sketch: props.sketch !== undefined,
			edit,
			double: false,
			shift: false,
			handles: null,
		})
		// a shape's words are its label, not a shape of their own: the end holds the shape
		const holder = (id: string) => {
			const shape = index.byId.get(id)
			return shape === undefined ? undefined : (heldBy(index, shape) ?? shape)
		}
		const shape = landed._tag === "Shape" ? holder(landed.leaf) : undefined
		const found =
			shape !== undefined && !isConnector(shape) && shape.kind !== "draw" && !isBoard(shape)
				? shape.id
				: attachNear(
						index,
						p,
						props.sketch === undefined ? ATTACH_PX / m.camera.zoom : bindDistance(m.camera.zoom),
					)
		const near = found === null ? undefined : holder(found)
		const on = near?.id === other ? undefined : near
		return on === undefined
			? null
			: props.sketch === undefined
				? { shape: on.id }
				: holdAt(seen(index, on), p, { zoom: m.camera.zoom, inside: alt })
	}
	/** The grid's cell, where there is one and Mod isn't held to go free of it. */
	const cellFor = (mod: boolean) => (mod || props.snapGrid === undefined ? null : props.snapGrid)
	/** Where something drawn at `p` is put: on the grid, or on a whole pixel. */
	const put = (p: Point, mod: boolean): Point => {
		const cell = cellFor(mod)
		return cell === null ? whole(p) : { x: onGrid(p.x, cell), y: onGrid(p.y, cell) }
	}
	const under = pointedAt(props, m)
	/** The line whose points are open, or asked to be: there, with points to change, and not locked. */
	const openLine = (id: string) => {
		const s = index.byId.get(id)
		return s !== undefined &&
			edit &&
			props.sketch !== undefined &&
			hasPoints(s) &&
			!isLocked(index, s)
			? s
			: undefined
	}
	/** The line pulled by the middle of a run: one with points to change, or an elbow, whose runs move. */
	const bentLine = (id: string) => {
		const s = index.byId.get(id)
		return (
			openLine(id) ??
			(s !== undefined && edit && props.sketch !== undefined && hasRuns(s) && !isLocked(index, s)
				? s
				: undefined)
		)
	}
	/** The steps grown so far, made and picked. */
	const finishGrowing = (g: Extract<Gesture, { readonly _tag: "Growing" }>): Result => {
		const shapes = grownSteps(props, index, g, idAt)
		const done = { ...m, counter: m.counter + shapes.length, gesture: idle }
		return shapes.length === 0
			? { model: done, events: [] }
			: {
					model: done,
					events: [
						change([create(shapes)]),
						requestSelect(shapes.filter((s) => !isConnector(s)).map((s) => s.id)),
					],
				}
	}
	/** The view moved, if it must be, to have these in it. */
	const seeing = (shown: CanvasViewportModel, b: Box | null): Result => {
		const camera = b === null || m.size.w === 0 ? null : bringIntoView(m.camera, b, m.size, insets)
		return camera === null
			? { model: shown, events: [] }
			: {
					model: { ...shown, camera, pendingReveal: null },
					events: [CanvasViewportEvents.RequestedMoveCamera({ camera })],
				}
	}
	const startLineEdit = (id: string): Result =>
		openLine(id) === undefined
			? none
			: {
					model: { ...m, gesture: { _tag: "LineEditing", id, picked: [], drag: null } },
					events: [requestSelect([id])],
				}
	/** A whiteboard's picture that can be cropped: there, and not locked. */
	const openPicture = (id: string) => {
		const s = index.byId.get(id)
		return s !== undefined &&
			s.kind === "image" &&
			s.src !== undefined &&
			edit &&
			props.sketch !== undefined &&
			!isLocked(index, s)
			? s
			: undefined
	}
	const startCrop = (id: string): Result =>
		openPicture(id) === undefined
			? none
			: {
					model: { ...m, gesture: { _tag: "Cropping", id, drag: null } },
					events: [requestSelect([id])],
				}
	/** What a line's drag has as the pointer goes to `p`. */
	const pulled = (
		line: Shape,
		drag: LineDrag,
		p: Point,
		message: Extract<CanvasViewportMessage, { readonly _tag: "MovedPointer" }>,
	): LineDrag => {
		const end = drag.what._tag === "Points" ? endHeld(line, drag.what.at) : null
		const moved =
			drag.moved || Math.hypot(p.x - drag.start.x, p.y - drag.start.y) * m.camera.zoom > DRAG_PX
		return {
			...drag,
			current: whole(p),
			moved,
			onto:
				end === null
					? null
					: landing(
							p,
							message.mod,
							message.alt,
							line[end === "from" ? "to" : "from"]?.shape ?? null,
							message.by !== "touch",
						),
		}
	}
	/** The line or arrow put down point by point, as far as it has been pressed: one step, picked, and the tool put away. */
	const finishPoints = (
		g: Extract<Gesture, { readonly _tag: "Pointing" }>,
		base: CanvasViewportModel = m,
	): Result => {
		const done = { ...base, gesture: idle }
		const last = g.points.at(-1)
		if (last === undefined) {
			return { model: done, events: [] }
		}
		const closed =
			g.kind === "line" && g.points.length > 2 && last.x === g.start.x && last.y === g.start.y
		const from = { ...g.start, ...(!closed && g.from) }
		const to = { ...last, ...(!closed && g.on) }
		const via = g.points.slice(0, -1)
		const [a, b] = via.length > 0 ? [from, to] : endsApart(index, LOOSE, from, to)
		const style = props.drawStyle
		const { points, x, y, w, h, ...ends } = placeLine(a, b, via)
		const id = idAt(0)
		const shape = newShape(
			props,
			g.kind,
			id,
			{ x, y, w, h },
			{
				...ends,
				route: style?.route ?? "straight",
				...(points.length > 0 && { points }),
				...(closed &&
					style !== undefined &&
					style.fill !== null && {
						fills: [{ id: `${id}-f`, color: style.fill }],
						...(style.fillStyle !== undefined &&
							style.fillStyle !== "solid" && { fillStyle: style.fillStyle }),
					}),
			},
		)
		const board = boardAt(index, g.start, new Set())
		return {
			model: { ...done, counter: m.counter + 1 },
			events: [
				change(createIn(index, shape, board)),
				requestSelect([id]),
				CanvasViewportEvents.RequestedTool({ tool: "select" }),
			],
		}
	}
	const startEditing = (id: string): Result => {
		const found = index.byId.get(id)
		// a box with one label edits the label: flowchart shapes are a shape and its text
		const label =
			found !== undefined && found.kind !== "text" && found.kind !== "sticky"
				? (index.children.get(id) ?? []).filter((c) => c.kind === "text")
				: []
		const shape = label.length === 1 ? label[0] : found
		// on a whiteboard a connector takes a label too
		const labelled = shape !== undefined && isConnector(shape) && props.sketch !== undefined
		if (
			shape === undefined ||
			!edit ||
			(shape.kind !== "text" && shape.kind !== "sticky" && !labelled)
		) {
			return none
		}
		return {
			model: { ...m, editing: shape.id, draft: shape.text ?? "", gesture: idle },
			events: [requestSelect([id])],
			focusDraft: true,
		}
	}
	/** What a press, a hover or a menu at a screen point lands on: the scene's own say, once for every path that asks (I6). */
	const aimAt = (
		screen: Point,
		how: {
			readonly by?: PointerKind
			readonly mod?: boolean
			readonly shift?: boolean
			readonly double?: boolean
			readonly tool?: CanvasTool
			readonly deep?: boolean
			/** a menu acts on what it is over, never on a handle */
			readonly withoutHandles?: boolean
		} = {},
	): Aim =>
		aim(index, m.camera, screen, {
			tool: how.tool ?? props.tool ?? "select",
			fine: how.by !== "touch",
			selection: props.selection,
			scope: m.scope,
			deep: how.deep ?? (how.mod === true || mode === "inspect"),
			sketch: props.sketch !== undefined,
			edit,
			double: how.double === true,
			shift: how.shift === true,
			handles:
				how.withoutHandles === true || (how.tool ?? props.tool ?? "select") !== "select" || !edit
					? null
					: handlesShown(index, m.camera, props, m),
		})
	// what fitting keeps clear of: the bars floating over the canvas, and the rulers
	const ruler = props.rulers === true ? RULER : 0
	const insets = {
		...props.insets,
		top: Math.max(props.insets?.top ?? 0, ruler),
		left: Math.max(props.insets?.left ?? 0, ruler),
	}
	const fitTo = (
		target: string,
		size: { readonly w: number; readonly h: number },
	): Camera | null => {
		// "all", one layer's id, or several ids joined by commas, fitted together
		const ids = target.split(",").filter((id) => index.byId.has(id))
		// opening on everything: the body of it, not a note left far off that would shrink it to a speck
		const boxes =
			target === "all"
				? (index.children.get(null) ?? [])
						.filter((s) => !isHidden(index, s))
						.map((s) => boundsOf(index, s))
				: []
		const bounds =
			target === "all"
				? union(mainCluster(boxes).flatMap((i) => boxes[i] ?? []))
				: ids.length === 0
					? null
					: union(shapesOf(index, ids).map((s) => boundsOf(index, s)))
		if (bounds === null || size.w === 0) {
			return null
		}
		// a tall, narrow viewport fits a wide board by its width; a design's frames fit whole, as drawn
		const narrow =
			props.sketch !== undefined &&
			size.w < 560 &&
			size.h > size.w &&
			bounds.w / bounds.h > size.w / size.h
		// …but not below half size: a wide board fitted whole on a phone is too small to read
		if (target === "all" && narrow) {
			return fitWidth(bounds, size, { maxZoom: 1, minZoom: 0.5, top: insets.top })
		}
		// a design's layer is gone close to; a whiteboard's shape keeps what is round it in view
		return fitBounds(bounds, size, {
			maxZoom: target === "all" || props.sketch !== undefined ? 1 : 8,
			padding: Math.min(64, size.w / 8),
			insets,
		})
	}
	const fit = (target: string): Camera | null => {
		const bounds =
			target === "all"
				? union(
						(index.children.get(null) ?? [])
							.filter((s) => !isHidden(index, s))
							.map((s) => boundsOf(index, s)),
					)
				: target === "selection"
					? selectionBounds(index, props.selection)
					: (() => {
							const shape = index.byId.get(target)
							return shape === undefined ? null : boundsOf(index, shape)
						})()
		if (bounds === null || m.size.w === 0) {
			return null
		}
		return fitBounds(bounds, m.size, { maxZoom: target === "all" ? 1 : 8, insets })
	}
	const zoomCenter = (zoom: number) => zoomAt(m.camera, { x: m.size.w / 2, y: m.size.h / 2 }, zoom)
	const moved = (camera: Camera): Result => ({
		model: { ...m, camera, pendingReveal: null },
		events: [CanvasViewportEvents.RequestedMoveCamera({ camera })],
	})

	/**
	 * What a double press opens, on the shape it landed on: a frame's name, a line's points, a
	 * picture's crop, words, a path's nodes, a bare shape's label, or the inside of a container.
	 * A double that can begin a carry waits for the release to call this; one that cannot, calls
	 * it at the press.
	 */
	const openTwice = (
		pick: string,
		landed: Aim,
		mod: boolean,
		base: CanvasViewportModel,
		events: ReadonlyArray<ViewportEvent>,
	): Result | null => {
		const shape = index.byId.get(pick)
		if (shape === undefined) {
			return null
		}
		const labels = (index.children.get(pick) ?? []).filter((c) => c.kind === "text")
		// on a whiteboard, double-clicking a frame's title types its name there
		if (
			landed._tag === "Shape" &&
			landed.title &&
			shape.kind === "frame" &&
			props.sketch !== undefined &&
			edit &&
			!isLocked(index, shape)
		) {
			return {
				model: { ...base, editing: pick, draft: shape.name, gesture: idle },
				events: [...events, requestSelect([pick])],
				focusDraft: true,
			}
		}
		// a line opens for its points to be changed, and an arrow does with Mod: alone, its words do
		if (openLine(pick) !== undefined && (shape.kind === "line" || mod)) {
			const opened = startLineEdit(pick)
			return {
				...opened,
				model: { ...base, gesture: opened.model.gesture },
				events: [...events, ...opened.events],
			}
		}
		if (openPicture(pick) !== undefined) {
			const opened = startCrop(pick)
			return {
				...opened,
				model: { ...base, gesture: opened.model.gesture },
				events: [...events, ...opened.events],
			}
		}
		if (
			shape.kind === "text" ||
			shape.kind === "sticky" ||
			(!isContainer(shape) && labels.length === 1) ||
			(isConnector(shape) && props.sketch !== undefined)
		) {
			return startEditing(pick)
		}
		if (shape.kind === "path" && editablePath(pick) !== undefined) {
			return startPathEdit(pick)
		}
		// on a whiteboard, double-clicking a bare shape starts its label
		const labelled = startLabel(shape, labels.length, base)
		if (labelled !== null) {
			return { ...labelled, events: [...events, ...labelled.events] }
		}
		if (isContainer(shape) && props.selection.includes(pick)) {
			const inner = pickTarget(index, landed._tag === "Shape" ? landed.leaf : null, pick, false)
			return {
				model: { ...base, scope: pick },
				events: inner === null ? [] : [requestSelect([inner])],
			}
		}
		return null
	}
	switch (message._tag) {
		case "MeasuredViewport": {
			const first = m.size.w === 0
			const next = { ...m, size: { w: message.w, h: message.h } }
			// keep a camera restored from history; otherwise start with everything in view, and keep
			// fitting as the viewport settles into its size until the person moves the camera
			const keep =
				m.camera.x !== initialCamera.x ||
				m.camera.y !== initialCamera.y ||
				m.camera.zoom !== initialCamera.zoom
			const target = first && m.pendingReveal === null && !keep ? "all" : m.pendingReveal
			if (target === null) {
				return { model: next, events: [] }
			}
			const camera = fitTo(target.split(":")[0] ?? "", next.size)
			return camera === null
				? { model: { ...next, pendingReveal: null }, events: [] }
				: {
						model: { ...next, camera, pendingReveal: target },
						events: [CanvasViewportEvents.RequestedMoveCamera({ camera })],
					}
		}
		case "ChangedReveal": {
			if (message.reveal === m.revealed) {
				return none
			}
			if (m.size.w === 0) {
				return {
					model: { ...m, pendingReveal: message.reveal, revealed: message.reveal },
					events: [],
				}
			}
			const camera = fitTo(message.reveal.split(":")[0] ?? "", m.size)
			return camera === null
				? { model: { ...m, revealed: message.reveal }, events: [] }
				: {
						model: { ...m, camera, revealed: message.reveal, pendingReveal: message.reveal },
						events: [CanvasViewportEvents.RequestedMoveCamera({ camera })],
					}
		}
		case "ChangedShow": {
			if (message.show === m.shown || m.size.w === 0) {
				return none
			}
			const target = index.byId.get(message.show.split(":")[0] ?? "")
			// SEEN (KIR-1353): a pick from 17% jumped to 100%. Only what asks to read words comes close
			const near =
				props.showNear === true && target !== undefined && m.camera.zoom < 0.5
					? centerOn({ ...m.camera, zoom: 1 }, center(boundsOf(index, target)), m.size)
					: null
			const camera =
				target === undefined
					? null
					: (bringIntoView(near ?? m.camera, boundsOf(index, target), m.size, insets) ?? near)
			return camera === null
				? { model: { ...m, shown: message.show }, events: [] }
				: {
						model: { ...m, camera, shown: message.show, pendingReveal: null },
						events: [CanvasViewportEvents.RequestedMoveCamera({ camera })],
					}
		}
		case "AskedLineEdit":
			return startLineEdit(message.id)
		case "AskedCrop":
			return startCrop(message.id)
		case "ChangedFollow":
			return m.size.w === 0
				? none
				: {
						model: {
							...m,
							camera:
								message.w === undefined || message.h === undefined
									? centerOn(m.camera, message, m.size)
									: fitBounds(
											{
												x: message.x - message.w / 2,
												y: message.y - message.h / 2,
												w: message.w,
												h: message.h,
											},
											m.size,
											{ padding: 0, maxZoom: Number.POSITIVE_INFINITY },
										),
							pendingReveal: null,
						},
						events: [],
					}
		case "ScrolledWheel": {
			const camera = message.zoom
				? wheelZoom(m.camera, message, message.dy)
				: panBy(m.camera, -message.dx, -message.dy)
			// the pointer is still where it was on screen, over another part of the canvas
			return settleCamera(
				m.pointer === null ? m : { ...m, pointer: { at: toWorld(camera, message), by: "mouse" } },
				camera,
			)
		}
		case "PinchedViewport": {
			// two fingers take over: whatever one finger started stops
			const pinched = panBy(
				zoomAt(m.camera, message, m.camera.zoom * message.scale),
				message.dx,
				message.dy,
			)
			return settleCamera(
				{
					...m,
					gesture: m.gesture._tag === "Idle" || m.gesture._tag === "Panning" ? m.gesture : idle,
				},
				pinched,
			)
		}
		case "LeftViewport":
			return {
				model: { ...m, hover: null, pointer: null },
				events: props.reportPointer === true ? [CanvasViewportEvents.LeftPointer()] : [],
			}
		case "PressedPointer": {
			if (m.gesture._tag === "Growing") {
				// a press makes the steps grown so far, then does what it does
				const grown = finishGrowing(m.gesture)
				const pressed = reduce(props, grown.model, message)
				return { ...pressed, events: [...grown.events, ...pressed.events] }
			}
			const p = world(message.x, message.y)
			const landed = aimAt(
				{ x: message.x, y: message.y },
				{
					by: message.by,
					mod: message.mod,
					double: message.clicks >= 2,
					shift: message.shift,
				},
			)

			// a touch on the canvas ends fitting as it settles: a bar that appears for a selection must not move the page
			const base: CanvasViewportModel = {
				...m,
				pointer: { at: p, by: message.by },
				holdDraft: false,
				dropped: null,
				pendingReveal: null,
			}
			// pressing anywhere but the words being edited finishes them first
			const finished =
				m.editing !== null && !(landed._tag === "Shape" && landed.leaf === m.editing)
					? finishDraft()
					: null
			const pre = finished === null ? base : { ...base, editing: null, draft: "" }
			const preEvents = finished?.events ?? []
			const out = (
				model: CanvasViewportModel,
				events: ReadonlyArray<ViewportEvent> = [],
			): Result => ({ model, events: [...preEvents, ...events] })
			if (m.gesture._tag === "PathEditing" && props.tool === "select" && !m.space) {
				const g = m.gesture
				const e = editablePath(g.id)
				const hit =
					e === undefined
						? null
						: partAt(
								e.path.nodes,
								{ x: p.x - e.shape.x, y: p.y - e.shape.y },
								PEN_CLOSE_PX / m.camera.zoom,
							)
				if (e !== undefined && hit !== null) {
					// a double-click on a node turns a corner smooth, or a curve back into a corner
					if (message.clicks >= 2 && hit.part === "node") {
						const nodes = e.path.nodes.map((n, i) => (i === hit.node ? toggleSmooth(e.path, i) : n))
						return out({ ...pre, gesture: { ...g, active: hit.node, drag: null } }, [
							commitPath(e, nodes),
						])
					}
					return out({
						...pre,
						gesture: {
							...g,
							active: hit.part === "node" ? hit.node : g.active,
							drag: { node: hit.node, part: hit.part, nodes: e.path.nodes, moved: false },
						},
					})
				}
				// a press off the nodes ends the editing and counts as an ordinary press
				const ended = reduce(props, { ...pre, gesture: idle }, message)
				return { ...ended, events: [...preEvents, ...ended.events] }
			}
			// a line being put down point by point holds still for the hand: the wheel moves the board under it
			if (m.gesture._tag === "Pointing" && (message.button !== 0 || m.space)) {
				return out(pre)
			}
			if (
				m.gesture._tag === "Cropping" &&
				props.tool === "select" &&
				message.button === 0 &&
				!m.space
			) {
				const picture = openPicture(m.gesture.id)
				const side = landed._tag === "Handle" && isHandle(landed.handle) ? landed.handle : null
				if (picture !== undefined && (side !== null || onPicture(seen(index, picture), p))) {
					return out({
						...pre,
						gesture: { ...m.gesture, drag: { what: side ?? "picture", start: p, current: p } },
					})
				}
				// a press anywhere else closes it and counts as an ordinary press
				const ended = reduce(props, { ...pre, gesture: idle }, message)
				return { ...ended, events: [...preEvents, ...ended.events] }
			}
			if (
				m.gesture._tag === "LineEditing" &&
				props.tool === "select" &&
				message.button === 0 &&
				!m.space
			) {
				const g = m.gesture
				const line = openLine(g.id)
				const handle =
					landed._tag === "Handle" ? /^(point|mid)-(\d+)$/u.exec(String(landed.handle)) : null
				const at = whole(p)
				if (line !== undefined && handle !== null) {
					const n = Number(handle[2])
					if (handle[1] === "mid") {
						return out({
							...pre,
							gesture: {
								...g,
								picked: [],
								drag: {
									what: { _tag: "Between", run: n },
									start: at,
									current: at,
									onto: null,
									moved: message.alt,
								},
							},
						})
					}
					// Shift adds a point to those picked, or takes it out; a press on one of several holds them all
					if (message.shift) {
						return out({
							...pre,
							gesture: {
								...g,
								picked: g.picked.includes(n)
									? g.picked.filter((each) => each !== n)
									: [...g.picked, n],
							},
						})
					}
					const picked = g.picked.includes(n) ? g.picked : [n]
					const end = endHeld(line, picked)
					return out({
						...pre,
						gesture: {
							...g,
							picked,
							drag: {
								what: { _tag: "Points", at: [n, ...picked.filter((each) => each !== n)] },
								start: at,
								current: at,
								onto: end === null ? null : holdOf(line[end]),
								moved: false,
							},
						},
					})
				}
				const run =
					line === undefined
						? null
						: runAt(index, line, p, (message.by === "touch" ? HIT_COARSE : HIT) / m.camera.zoom)
				// Alt on the line puts a point there
				if (run !== null && message.alt) {
					return out({
						...pre,
						gesture: {
							...g,
							picked: [],
							drag: {
								what: { _tag: "Between", run },
								start: at,
								current: at,
								onto: null,
								moved: true,
							},
						},
					})
				}
				if (run !== null) {
					return out({ ...pre, gesture: { ...g, picked: [] } })
				}
				// a press anywhere else closes it and counts as an ordinary press
				const ended = reduce(props, { ...pre, gesture: idle }, message)
				return { ...ended, events: [...preEvents, ...ended.events] }
			}
			const byHand =
				props.penMode === true && message.by === "touch" && editTools.has(props.tool ?? "select")
			if (message.button === 1 || m.space || props.tool === "hand" || byHand) {
				return out({ ...pre, gesture: { _tag: "Panning", last: { x: message.x, y: message.y } } })
			}
			if (m.gesture._tag === "Pointing") {
				const g = m.gesture
				// another tool taken up meanwhile: the line is kept as it is, and the press is that tool's
				if (props.tool !== g.kind) {
					const kept = finishPoints(g)
					const pressed = reduce(props, kept.model, message)
					return {
						...pressed,
						events: [...kept.events.filter((e) => e._tag !== "RequestedTool"), ...pressed.events],
					}
				}
				const last = g.points.at(-1)
				const at = message.shift ? steppedAngle(last ?? g.start, p) : put(p, message.mod)
				const near = (q: Point) =>
					Math.hypot(at.x - q.x, at.y - q.y) * m.camera.zoom <= PEN_CLOSE_PX
				// a press on the last point ends it: a double press does, and a finger's second tap
				if (last === undefined ? near(g.start) : near(last)) {
					return last === undefined ? out(pre) : finishPoints(g, pre)
				}
				if (closesLoop(g, at, m.camera.zoom)) {
					return finishPoints({ ...g, points: [...g.points, g.start], on: null }, pre)
				}
				const on = landing(
					at,
					message.mod,
					message.alt,
					g.from?.shape ?? null,
					message.by !== "touch",
				)
				const next = { ...g, points: [...g.points, at], on, current: at, to: on }
				// an arrow that reaches a shape is there, and an elbow has its two ends and nothing between
				return (g.kind === "arrow" && on !== null) || props.drawStyle?.route === "elbow"
					? finishPoints(next, pre)
					: out({ ...pre, gesture: next })
			}
			const screen = { x: message.x, y: message.y }
			const ruler = props.rulers === true ? rulerAt(screen) : null
			if (ruler !== null) {
				return out(
					edit
						? {
								...pre,
								gesture: {
									_tag: "Guiding",
									axis: ruler,
									index: -1,
									at: worldAt(m.camera, ruler, screen[ruler]),
									off: true,
								},
							}
						: pre,
				)
			}
			const guide =
				edit && props.tool === "select" && landed._tag !== "Handle"
					? guideAt(m.camera, props.guides ?? [], screen)
					: -1
			const guideLine = props.guides?.[guide]
			if (guideLine !== undefined) {
				return out({
					...pre,
					gesture: {
						_tag: "Guiding",
						axis: guideLine.axis,
						index: guide,
						at: guideLine.at,
						off: false,
					},
				})
			}
			const tool = props.tool
			if (tool === "comment") {
				if (!canComment(props)) {
					return out(pre)
				}
				const picked = pickOf(landed)
				const leaf = picked === null ? null : index.byId.get(picked)
				return out(pre, [
					CanvasViewportEvents.RequestedComment({
						x: round(p.x),
						y: round(p.y),
						shape: leaf?.id ?? null,
					}),
				])
			}
			if (tool === "laser") {
				return out({ ...pre, gesture: { _tag: "Lasering", points: [[p.x, p.y]] }, trail: [] })
			}
			if (edit && tool === "path") {
				const g = m.gesture._tag === "Penning" ? m.gesture : null
				if (g === null) {
					return out({
						...pre,
						gesture: { _tag: "Penning", nodes: [{ x: round(p.x), y: round(p.y) }], dragging: true },
					})
				}
				// a press on the first node closes the path
				if (
					g.nodes.length >= 2 &&
					nodeAt(g.nodes.slice(0, 1), p, PEN_CLOSE_PX / m.camera.zoom) === 0
				) {
					return finishPath(g.nodes, true)
				}
				// so does a double-click, or a press on the last node: what a finger has in place of Enter
				if (
					message.clicks >= 2 ||
					(g.nodes.length >= 2 && nodeAt(g.nodes.slice(-1), p, PEN_CLOSE_PX / m.camera.zoom) === 0)
				) {
					return finishPath(g.nodes, false)
				}
				return out({
					...pre,
					gesture: {
						_tag: "Penning",
						nodes: [...g.nodes, { x: round(p.x), y: round(p.y) }],
						dragging: true,
					},
				})
			}
			if (edit && (tool === "pen" || tool === "highlighter")) {
				return out({
					...pre,
					gesture: {
						_tag: "Drawing",
						points: [[p.x, p.y]],
						...(message.pressure !== undefined && { pressures: [message.pressure] }),
					},
				})
			}
			if (edit && tool === "eraser") {
				const under = aimAt(
					{ x: message.x, y: message.y },
					{
						tool: "eraser",
						deep: true,
						by: message.by,
					},
				)
				const hit = under._tag === "Shape" ? under.id : null
				const top =
					hit === null
						? undefined
						: [...shapesOf(index, [hit]), ...ancestorsOf(index, hit)]
								.reverse()
								.find((s) => erasable(index, s))
				return out({
					...pre,
					gesture: {
						_tag: "Erasing",
						ids: top === undefined ? [] : [top.id],
						...(message.by !== "mouse" && { by: message.by }),
					},
				})
			}
			if (edit && editTools.has(tool) && isShapeKind(tool)) {
				return out({
					...pre,
					gesture: {
						_tag: "Creating",
						kind: tool,
						start: put(p, message.mod),
						current: put(p, message.mod),
						centred: false,
						from:
							tool === "arrow" || tool === "line"
								? landing(p, message.mod, message.alt, null, message.by !== "touch")
								: null,
						to: null,
					},
				})
			}
			// the select tool
			// a container drawn round things: its click picks it, its drag marquees in it
			if (landed._tag === "Container" && edit && unlocked(index)(landed.id)) {
				if (message.clicks >= 2 && m.scope !== null) {
					return out({ ...pre, scope: null })
				}
				const base = message.shift ? props.selection : []
				return out(
					{
						...pre,
						gesture: {
							_tag: "Marquee",
							start: p,
							current: p,
							base,
							scope: landed.scope,
							onRest: { _tag: "Pick", id: landed.id },
						},
					},
					!message.shift && props.selection.length > 0 ? [requestSelect([])] : [],
				)
			}
			if (landed._tag === "Selection" && edit && mode !== "inspect") {
				// the press is inside what is picked: it moves, whatever lies under it
				const ids = topmost(index, props.selection).filter(unlocked(index))
				if (ids.length === 0) {
					return out(pre)
				}
				return out({
					...pre,
					gesture: {
						_tag: "Moving",
						ids,
						start: p,
						current: p,
						started: false,
						duplicate: message.alt,
						dx: 0,
						dy: 0,
						guides: [],
						gaps: [],
						hints: [],
						pick: null,
						...(message.clicks >= 2 && {
							twin:
								(landed.leaf !== null
									? pickTarget(index, landed.leaf, m.scope, false)
									: undefined) ?? (ids.length === 1 ? ids[0] : undefined),
						}),
						drop: null,
						slot: null,
					},
				})
			}
			if (landed._tag === "Handle") {
				const handle = landed.handle
				const frame =
					props.selection.length === 1 ? index.byId.get(props.selection[0] ?? "") : undefined
				if (isSpacingHandle(handle) && edit && frame?.layout !== undefined) {
					const from = spacingValue(frame, handle)
					return out({
						...pre,
						gesture: {
							_tag: "Spacing",
							id: frame.id,
							handle,
							start: p,
							from,
							value: from,
							sides: spacingSides(handle, message),
							hit: null,
						},
					})
				}
				if (handle === "link" && mode === "prototype" && props.selection.length === 1) {
					return out({
						...pre,
						gesture: { _tag: "Linking", from: props.selection[0] ?? "", current: p, to: null },
					})
				}
				if (!edit) {
					return out(pre)
				}
				const middle = /^mid-(\d+)$/u.exec(String(handle))
				if (middle !== null) {
					const line = props.selection.length === 1 ? bentLine(props.selection[0] ?? "") : undefined
					const run = Number(middle[1])
					// pressed twice, a run of an elbow that was put somewhere is let go
					const freed = line !== undefined && message.clicks >= 2 ? letGo(index, line, run) : null
					if (freed !== null) {
						return { model: { ...pre, gesture: idle }, events: [...preEvents, change([freed])] }
					}
					// pressed twice it is the line that is meant: its points, or an arrow's words
					if (line !== undefined && message.clicks >= 2) {
						const opened =
							openLine(line.id) !== undefined && (line.kind === "line" || message.mod)
								? startLineEdit(line.id)
								: startEditing(line.id)
						return {
							...opened,
							model: {
								...pre,
								editing: opened.model.editing,
								draft: opened.model.draft,
								gesture: opened.model.gesture,
							},
							events: [...preEvents, ...opened.events],
						}
					}
					return out(
						line === undefined
							? pre
							: {
									...pre,
									gesture: {
										_tag: "Bending",
										id: line.id,
										drag: {
											what: { _tag: hasRuns(line) ? "Run" : "Between", run },
											start: whole(p),
											current: whole(p),
											onto: null,
											moved: false,
										},
									},
								},
					)
				}
				const end = END_HANDLES[String(handle)]
				if (end !== undefined) {
					const line =
						props.selection.length === 1 ? index.byId.get(props.selection[0] ?? "") : undefined
					if (line === undefined || !isConnector(line) || isLocked(index, line)) {
						return out(pre)
					}
					return out({
						...pre,
						gesture: {
							_tag: "Ending",
							id: line.id,
							end,
							current: whole(p),
							onto: holdOf(line[end]),
						},
					})
				}
				const ids = topmost(index, props.selection).filter(unlocked(index))
				if (ids.length === 0) {
					return out(pre)
				}
				if (handle === "rotate") {
					// a line turns with what else is picked, about the middle of it all
					const boxed = shapesOf(index, ids)
						.filter((s) => !isConnector(s))
						.map((s) => s.id)
					if (boxed.length === 0) {
						return out(pre)
					}
					const turnable = boxed.length === 1 && props.sketch === undefined ? boxed : ids
					const [one] = turnable.length === 1 ? shapesOf(index, turnable) : []
					const single = one === undefined ? undefined : seen(index, one)
					const bounds =
						single !== undefined
							? box(single.x, single.y, single.w, single.h)
							: selectionBounds(index, turnable)
					if (bounds === null) {
						return out(pre)
					}
					const origin = center(bounds)
					const startAngle = (Math.atan2(p.y - origin.y, p.x - origin.x) * 180) / Math.PI
					const from = single?.rotation ?? 0
					return out({
						...pre,
						gesture: {
							_tag: "Rotating",
							ids: turnable,
							origin,
							startAngle,
							from,
							angle: from,
							bounds,
						},
					})
				}
				if (!isHandle(handle)) {
					return out(pre)
				}
				const slanted = slantedAlone(
					index,
					ids.length === 1 ? index.byId.get(ids[0] ?? "") : undefined,
				)
				const from =
					slanted === undefined
						? selectionBounds(index, ids)
						: box(slanted.x, slanted.y, slanted.w, slanted.h)
				if (from === null) {
					return out(pre)
				}
				return out({
					...pre,
					gesture: {
						_tag: "Resizing",
						ids,
						handle,
						start: p,
						from,
						to: from,
						guides: [],
						gaps: [],
						hints: [],
					},
				})
			}
			const pick = pickOf(landed)
			// a double that cannot begin a carry opens at once; one that can, opens only if it
			// comes to rest — a browser counts a click and the next press as two clicks, and what
			// that press begins must still be a drag (I3)
			const deferrable = edit && mode !== "inspect" && (tool === undefined || tool === "select")
			if (message.clicks >= 2 && pick !== null && !deferrable) {
				const opened = openTwice(pick, landed, message.mod, pre, preEvents)
				if (opened !== null) {
					return opened
				}
			}
			if (pick === null) {
				if (message.clicks >= 2 && m.scope !== null) {
					return out({ ...pre, scope: null })
				}
				// on a whiteboard, double-clicking where nothing is starts a text there, as the text tool's click would
				if (message.clicks >= 2 && edit && props.sketch !== undefined) {
					const id = idAt(0)
					const board = boardAt(index, p, new Set())
					const shape = textAt(props, id, p)
					return {
						model: { ...pre, counter: m.counter + 1, editing: id, draft: "" },
						events: [
							...preEvents,
							change(createIn(index, shape, board), wordsGroup(id)),
							requestSelect([id]),
						],
						focusDraft: true,
					}
				}
				// a board's empty area, or the page: draw a marquee there
				const leafId = landed._tag === "Canvas" ? landed.leaf : null
				const leaf = leafId === null ? null : index.byId.get(leafId)
				const scope =
					leaf !== null && leaf !== undefined && isBoard(leaf) && !isLocked(index, leaf)
						? leaf.id
						: landed._tag === "Canvas"
							? landed.scope
							: m.scope
				const base = message.shift ? props.selection : []
				// the whole of what is locked: a group before what is in it
				const locked =
					leaf === null || leaf === undefined || props.sketch === undefined || !edit
						? undefined
						: [leaf, ...ancestorsOf(index, leaf.id)].findLast((s) => s.locked === true)
				return out(
					{
						...pre,
						gesture: {
							_tag: "Marquee",
							start: p,
							current: p,
							base,
							scope,
							onRest: locked === undefined ? null : { _tag: "Unlock", id: locked.id },
						},
					},
					!message.shift && props.selection.length > 0 ? [requestSelect([])] : [],
				)
			}
			// leaving the entered container when clicking outside it
			const scope = m.scope !== null && !isInside(index, pick, m.scope) ? null : pre.scope
			if (message.shift) {
				const selection = props.selection.includes(pick)
					? props.selection.filter((id) => id !== pick)
					: [...props.selection, pick]
				return out({ ...pre, scope }, [requestSelect(selection)])
			}
			const already = props.selection.includes(pick)
			const ids = already ? props.selection : [pick]
			const movable = edit && mode !== "inspect"
			return out(
				{
					...pre,
					scope,
					gesture: movable
						? {
								_tag: "Moving",
								ids,
								start: p,
								current: p,
								started: false,
								duplicate: message.alt,
								dx: 0,
								dy: 0,
								guides: [],
								gaps: [],
								hints: [],
								pick: already && props.selection.length > 1 ? pick : null,
								...(message.clicks >= 2 && { twin: pick }),
								drop: null,
								slot: null,
							}
						: idle,
				},
				already ? [] : [requestSelect([pick])],
			)
		}
		case "MovedPointer": {
			const p = world(message.x, message.y)
			const presence =
				props.reportPointer === true
					? [
							CanvasViewportEvents.MovedPointer({
								x: round(p.x),
								y: round(p.y),
								laser: m.gesture._tag === "Lasering",
							}),
						]
					: []
			const g = m.gesture
			const base = { ...m, pointer: { at: p, by: message.by }, alt: message.alt }
			switch (g._tag) {
				case "Idle": {
					const hover =
						props.tool === "select"
							? pickOf(aimAt({ x: message.x, y: message.y }, { by: message.by, mod: message.mod }))
							: props.tool === "comment"
								? pickOf(
										aimAt({ x: message.x, y: message.y }, { tool: "comment", mod: message.mod }),
									)
								: // the shape a line started here would be on
									edit &&
									  props.sketch !== undefined &&
									  (props.tool === "arrow" || props.tool === "line")
									? (landing(p, message.mod, message.alt, null, message.by !== "touch")?.shape ??
										null)
									: null
					return { model: { ...base, hover }, events: presence }
				}
				case "Panning":
					return {
						model: {
							...base,
							camera: panBy(m.camera, message.x - g.last.x, message.y - g.last.y),
							pendingReveal: null,
							gesture: { ...g, last: { x: message.x, y: message.y } },
						},
						events: presence,
					}
				case "Moving": {
					let dx = p.x - g.start.x,
						dy = p.y - g.start.y
					const started = g.started || Math.hypot(dx, dy) * m.camera.zoom > DRAG_PX
					if (!started) {
						return { model: base, events: presence }
					}
					const along = !message.shift ? null : Math.abs(dx) > Math.abs(dy) ? "x" : "y"
					if (along !== null) {
						if (along === "x") {
							dy = 0
						} else {
							dx = 0
						}
					}
					const ids = topmost(index, g.ids)
					const bounds = selectionBounds(index, ids)
					const moving = new Set(
						ids.flatMap((id) => [id, ...descendantsOf(index, id).map((d) => d.id)]),
					)
					// inside their auto-layout frame, layers take a place in its order: no snapping, no dropping elsewhere
					const slot = message.alt ? null : flowSlot(index, ids, p)
					const drop = slot === null ? boardAt(index, p, moving) : null
					let guides: ReadonlyArray<Guide> = [],
						gaps: ReadonlyArray<Gap> = []
					const cell = cellFor(message.mod)
					if (slot === null && bounds !== null && cell !== null) {
						// Shift keeps it on its line, whether the grid has that line or not
						if (along !== "y") {
							dx = onGrid(bounds.x + dx, cell) - bounds.x
						}
						if (along !== "x") {
							dy = onGrid(bounds.y + dy, cell) - bounds.y
						}
					} else if (slot === null && bounds !== null && props.snap !== false && !message.mod) {
						const lines = snapLines(index, props, [
							...ids.map((id) => index.byId.get(id)?.parent ?? null),
							drop,
						])
						const snapped = snapMove(
							{ ...bounds, x: bounds.x + dx, y: bounds.y + dy },
							snapTargets(index, ids, view),
							SNAP_PX / m.camera.zoom,
							lines,
						)
						dx += snapped.dx
						dy += snapped.dy
						guides = snapped.guides
						gaps = snapped.gaps
					}
					// land on whole pixels, as the inspector shows them
					if (bounds !== null) {
						dx = Math.round(bounds.x + dx) - bounds.x
						dy = Math.round(bounds.y + dy) - bounds.y
					}
					// the distances to what's nearest, on the axes an equal gap isn't already marking
					const hints =
						slot !== null || bounds === null
							? []
							: nearestGaps(
									{ ...bounds, x: bounds.x + dx, y: bounds.y + dy },
									snapTargets(index, ids, view),
									["left", "right", "top", "bottom"],
								).filter((h) => !gaps.some((gap) => gap.axis === h.axis))
					return {
						model: {
							...base,
							hover: null,
							gesture: {
								...g,
								current: p,
								started: true,
								dx,
								dy,
								guides,
								gaps,
								hints,
								drop,
								slot,
								duplicate: message.alt,
							},
						},
						events: presence,
					}
				}
				case "Resizing": {
					const single = g.ids.length === 1 ? index.byId.get(g.ids[0] ?? "") : undefined
					const rotation = slantedAlone(index, single)?.rotation ?? 0
					// on a grid, it is the edge dragged that lands there, wherever on it the pointer took hold; a turned shape has none along it
					const cell = rotation === 0 ? cellFor(message.mod) : null
					const pulledTo = (at: number, d: number) =>
						cell === null ? d : onGrid(at + d, cell) - at
					const dx = pulledTo(
						g.handle.includes("w") ? g.from.x : g.from.x + g.from.w,
						p.x - g.start.x,
					)
					const dy = pulledTo(
						g.handle.includes("n") ? g.from.y : g.from.y + g.from.h,
						p.y - g.start.y,
					)
					// words keep their shape: sized by a corner, whatever holds them does too
					const texts = props.sketch === undefined ? [] : sizedTexts(index, g.ids)
					const scaled = texts.length > 0 && scalesWords(g.handle)
					const keepRatio = message.shift || single?.kind === "image"
					const options = {
						keepRatio:
							single?.kind === "image"
								? !message.shift
								: scaled || (keepRatio && (single === undefined || texts[0] !== single)),
						fromCenter: message.alt,
					}
					if (rotation !== 0) {
						const sized = resizeTurned(g.from, rotation, g.handle, dx, dy, options)
						return {
							model: {
								...base,
								gesture: {
									...g,
									to: {
										x: Math.round(sized.x),
										y: Math.round(sized.y),
										w: Math.max(1, Math.round(sized.w)),
										h: Math.max(1, Math.round(sized.h)),
									},
									guides: [],
									gaps: [],
									hints: [],
								},
							},
							events: presence,
						}
					}
					let to = resizeBox(g.from, g.handle, dx, dy, options)
					let guides: ReadonlyArray<Guide> = [],
						gaps: ReadonlyArray<Gap> = []
					if (
						cell === null &&
						props.snap !== false &&
						!options.keepRatio &&
						!options.fromCenter &&
						!message.mod
					) {
						const flippedX =
							(g.handle.includes("e") && to.x < g.from.x) ||
							(g.handle.includes("w") && to.x + to.w > g.from.x + g.from.w)
						const flippedY =
							(g.handle.includes("s") && to.y < g.from.y) ||
							(g.handle.includes("n") && to.y + to.h > g.from.y + g.from.h)
						const sideX = g.handle.includes("e")
							? flippedX
								? "start"
								: "end"
							: g.handle.includes("w")
								? flippedX
									? "end"
									: "start"
								: null
						const sideY = g.handle.includes("s")
							? flippedY
								? "start"
								: "end"
							: g.handle.includes("n")
								? flippedY
									? "end"
									: "start"
								: null
						const snapped = snapEdges(
							to,
							snapTargets(index, g.ids, view),
							SNAP_PX / m.camera.zoom,
							{ x: sideX, y: sideY },
							snapLines(
								index,
								props,
								g.ids.map((id) => index.byId.get(id)?.parent ?? null),
							),
						)
						to = snapped.box
						guides = snapped.guides
						gaps = snapped.gaps
					}
					const x0 = Math.round(to.x),
						y0 = Math.round(to.y)
					to = { x: x0, y: y0, w: Math.round(to.x + to.w) - x0, h: Math.round(to.y + to.h) - y0 }
					// never shorter than its words: the side not being dragged stays where it is
					const words = single === undefined ? undefined : labelOf(index, single)
					if (single !== undefined && words !== undefined) {
						const h = Math.max(to.h, heightToHold(single, words, Math.max(1, to.w)))
						const rises = g.handle.includes("n") && to.y < g.from.y + g.from.h
						to = { ...to, y: rises ? to.y + to.h - h : to.y, h }
					}
					// a text pulled by a side is no narrower than a letter, and as tall as its lines
					if (single !== undefined && texts[0] === single && !scaled) {
						const w = Math.max(to.w, narrowest(single))
						to = {
							x:
								to.w >= w
									? to.x
									: message.alt
										? Math.round(g.from.x + (g.from.w - w) / 2)
										: g.handle === "w"
											? g.from.x + g.from.w - w
											: g.from.x,
							y: to.y,
							w,
							h: fitText({ ...single, w, textBox: "wrap" }).h,
						}
					}
					// the distances from the sides being dragged to what's nearest them
					const sides = [
						g.handle.includes("w") && "left",
						g.handle.includes("e") && "right",
						g.handle.includes("n") && "top",
						g.handle.includes("s") && "bottom",
					].filter((x): x is "left" | "right" | "top" | "bottom" => x !== false)
					const hints = nearestGaps(to, snapTargets(index, g.ids, view), sides).filter(
						(h) => !gaps.some((gap) => gap.axis === h.axis),
					)
					return {
						model: { ...base, gesture: { ...g, to, guides, gaps, hints } },
						events: presence,
					}
				}
				case "Rotating": {
					const a = (Math.atan2(p.y - g.origin.y, p.x - g.origin.x) * 180) / Math.PI
					let angle = g.from + a - g.startAngle
					angle = (((angle % 360) + 540) % 360) - 180
					if (message.shift) {
						angle = Math.round(angle / 15) * 15
					}
					return { model: { ...base, gesture: { ...g, angle: round(angle, 1) } }, events: presence }
				}
				case "Marquee":
					return { model: { ...base, gesture: { ...g, current: p } }, events: presence }
				case "Creating": {
					let current = put(p, message.mod)
					if (message.shift) {
						const dx = p.x - g.start.x,
							dy = p.y - g.start.y
						if (g.kind === "line" || g.kind === "arrow") {
							current = steppedAngle(g.start, p)
						} else {
							const cell = cellFor(message.mod),
								far = Math.max(Math.abs(dx), Math.abs(dy))
							const s = cell === null ? far : onGrid(far, cell)
							current = {
								x: g.start.x + Math.sign(dx || 1) * s,
								y: g.start.y + Math.sign(dy || 1) * s,
							}
						}
					}
					// an end just short of a shape is taken by it, as one on it is
					const to =
						g.kind === "arrow" || g.kind === "line"
							? landing(
									current,
									message.mod,
									message.alt,
									g.from?.shape ?? null,
									message.by !== "touch",
								)
							: null
					return {
						model: {
							...base,
							gesture: { ...g, current, centred: message.alt && fromMiddle(g.kind), to },
						},
						events: presence,
					}
				}
				case "Pointing": {
					const at = message.shift
						? steppedAngle(g.points.at(-1) ?? g.start, p)
						: put(p, message.mod)
					const current = closesLoop(g, at, m.camera.zoom) ? g.start : at
					return {
						model: {
							...base,
							gesture: {
								...g,
								current,
								to:
									current === g.start
										? null
										: landing(
												at,
												message.mod,
												message.alt,
												g.from?.shape ?? null,
												message.by !== "touch",
											),
							},
						},
						events: presence,
					}
				}
				case "Drawing": {
					const points = thinPoints([...g.points, [p.x, p.y]], 1.5 / m.camera.zoom)
					// the new point is the last, in place of the one before it where they are too near to keep both
					const pressures =
						g.pressures === undefined
							? undefined
							: [
									...g.pressures.slice(0, points.length - 1),
									...(message.pressure === undefined ? g.pressures.slice(-1) : [message.pressure]),
								]
					return {
						model: {
							...base,
							gesture: { ...g, points, ...(pressures !== undefined && { pressures }) },
						},
						events: presence,
					}
				}
				case "PathEditing": {
					const e = g.drag === null ? undefined : editablePath(g.id)
					if (g.drag === null || e === undefined) {
						return { model: base, events: presence }
					}
					const d = g.drag
					const to = { x: round(p.x - e.shape.x), y: round(p.y - e.shape.y) }
					// Alt breaks a handle from its partner
					const nodes = d.nodes.map((n, i) =>
						i === d.node ? dragPart(n, d.part, to, !message.alt) : n,
					)
					return {
						model: { ...base, gesture: { ...g, drag: { ...d, nodes, moved: true } } },
						events: presence,
					}
				}
				case "Penning": {
					if (!g.dragging) {
						return { model: base, events: presence }
					}
					const last = g.nodes.at(-1)
					if (last === undefined) {
						return { model: base, events: presence }
					}
					return {
						model: {
							...base,
							gesture: {
								...g,
								nodes: [
									...g.nodes.slice(0, -1),
									smoothNode(last, { x: round(p.x), y: round(p.y) }),
								],
							},
						},
						events: presence,
					}
				}
				case "Erasing": {
					// the eraser takes what's on a section, never the section itself; with Alt held it gives back what it took
					const under = aimAt(
						{ x: message.x, y: message.y },
						{ tool: "eraser", deep: true, by: message.by },
					)
					const taken = [
						...crossed(index, m.pointer?.at ?? p, p, m.camera.zoom, g.by ?? "mouse"),
						under._tag === "Shape" ? under.id : null,
					].flatMap((one) => {
						const hit = one === null ? null : pickTarget(index, one, null, true)
						const root = hit === null ? null : (topmost(index, [hit])[0] ?? hit)
						const top =
							root === null
								? undefined
								: [...shapesOf(index, [root]), ...ancestorsOf(index, root)]
										.reverse()
										.find((s) => erasable(index, s))
						return top === undefined ? [] : [top.id]
					})
					const ids = message.alt
						? g.ids.filter((id) => !taken.includes(id))
						: [...new Set([...g.ids, ...taken])]
					return {
						model: { ...base, gesture: ids.length === g.ids.length ? g : { ...g, ids } },
						events: presence,
					}
				}
				case "Ending": {
					const onto = landing(
						p,
						message.mod,
						message.alt,
						index.byId.get(g.id)?.[g.end === "from" ? "to" : "from"]?.shape ?? null,
						message.by !== "touch",
					)
					return {
						model: { ...base, gesture: { ...g, current: put(p, message.mod), onto } },
						events: presence,
					}
				}
				case "Bending": {
					const line = bentLine(g.id)
					return {
						model: {
							...base,
							gesture: line === undefined ? idle : { ...g, drag: pulled(line, g.drag, p, message) },
						},
						events: presence,
					}
				}
				case "Linking": {
					const to = boardAt(
						index,
						p,
						new Set([g.from, ...ancestorsOf(index, g.from).map((a) => a.id)]),
					)
					return { model: { ...base, gesture: { ...g, current: p, to } }, events: presence }
				}
				case "Lasering":
					return {
						model: {
							...base,
							gesture: {
								...g,
								points: [...g.points, laserPoint(p)].slice(-60),
							},
						},
						events: presence,
					}
				case "Spacing": {
					const frame = index.byId.get(g.id)
					if (frame === undefined) {
						return { model: base, events: presence }
					}
					// Alt sets the opposite side too and Shift all four; the gap steps by 8 with Shift
					const sides = spacingSides(g.handle, message)
					const raw = g.from + spacingDelta(frame, g.handle, p.x - g.start.x, p.y - g.start.y)
					const snapped =
						g.handle === "gap" && message.shift
							? { value: Math.max(0, Math.round(raw / 8) * 8), hit: null }
							: snapSpacing(frame, g.handle, sides, raw, m.camera.zoom)
					return { model: { ...base, gesture: { ...g, ...snapped, sides } }, events: presence }
				}
				case "Growing":
					return { model: base, events: presence }
				case "Guiding": {
					const screen = { x: message.x, y: message.y }
					return {
						model: {
							...base,
							gesture: {
								...g,
								at: worldAt(m.camera, g.axis, screen[g.axis]),
								off: props.rulers === true && overRuler(g.axis, screen),
							},
						},
						events: presence,
					}
				}
				case "Cropping":
					return {
						model:
							g.drag === null
								? base
								: { ...base, gesture: { ...g, drag: { ...g.drag, current: p } } },
						events: presence,
					}
				case "LineEditing": {
					const line = openLine(g.id)
					if (line === undefined || g.drag === null) {
						return { model: base, events: presence }
					}
					return {
						model: { ...base, gesture: { ...g, drag: pulled(line, g.drag, p, message) } },
						events: presence,
					}
				}
			}
			return none
		}
		case "ReleasedPointer": {
			const g = m.gesture
			const done = { ...m, gesture: idle }
			const nextTool = (tool: CanvasTool): ReadonlyArray<ViewportEvent> =>
				stickyTools.has(tool) ? [] : [CanvasViewportEvents.RequestedTool({ tool: "select" })]
			switch (g._tag) {
				case "Idle":
					return none
				case "Pointing":
					return none
				case "Penning":
					return { model: { ...m, gesture: { ...g, dragging: false } }, events: [] }
				case "PathEditing": {
					const e = editablePath(g.id)
					return {
						model: { ...m, gesture: { ...g, drag: null } },
						events:
							e === undefined || g.drag === null || !g.drag.moved
								? []
								: [commitPath(e, g.drag.nodes)],
					}
				}
				case "Panning":
					return {
						model: done,
						events: [CanvasViewportEvents.RequestedMoveCamera({ camera: m.camera })],
					}
				case "Spacing": {
					const frame = index.byId.get(g.id)
					return frame === undefined || (g.value === g.from && g.sides === "one")
						? { model: done, events: [] }
						: {
								model: { ...done, dropped: hold(props, index, g) },
								events: [change([spacingChange(frame, g.handle, g.value, g.sides)])],
							}
				}
				case "Guiding": {
					// a press on a ruler that never leaves it adds nothing
					if (g.off && g.index < 0) {
						return { model: done, events: [] }
					}
					// nor does a click on a guide that leaves it where it was
					if (!g.off && g.index >= 0 && props.guides?.[g.index]?.at === g.at) {
						return { model: done, events: [] }
					}
					return {
						model: done,
						events: [
							CanvasViewportEvents.RequestedGuides({
								guides: dropGuide(props.guides ?? [], g, g.off),
							}),
						],
					}
				}
				case "Moving": {
					if (!g.started) {
						if (g.twin !== undefined) {
							const again = aimAt({ x: message.x, y: message.y }, { double: true })
							const opened = openTwice(g.twin, again, message.mod, done, [])
							if (opened !== null) {
								return opened
							}
						}
						return { model: done, events: g.pick !== null ? [requestSelect([g.pick])] : [] }
					}
					const ids = topmost(index, g.ids)
					if (g.duplicate) {
						const copy = runCommand(props.shapes, ids, "duplicate", idAt)
						const created = copy.changes.flatMap((c) => (c._tag === "Create" ? c.shapes : []))
						const made = indexScene(created)
						const shifted = shapesOf(made, copy.selection).flatMap((root) => {
							const by = wayUnturned(turnIn(index, root.parent), { x: g.dx, y: g.dy })
							return [root, ...descendantsOf(made, root.id)].map((s) => ({
								...s,
								x: s.x + by.x,
								y: s.y + by.y,
								...(s.from && { from: { ...s.from, x: s.from.x + by.x, y: s.from.y + by.y } }),
								...(s.to && { to: { ...s.to, x: s.to.x + by.x, y: s.to.y + by.y } }),
							}))
						})
						return {
							model: { ...done, counter: m.counter + created.length },
							events: [change([create(shifted)]), requestSelect(copy.selection)],
						}
					}
					if (g.slot !== null) {
						const reorder = flowChanges(index, ids, g.slot)
						return { model: done, events: reorder.length === 0 ? [] : [change(reorder)] }
					}
					const changes: Array<CanvasChange> = [moveChanges(props.shapes, ids, g.dx, g.dy)]
					// dropping onto a board moves shapes into it; dragging out of one moves them onto the page
					const movable = ids.filter((id) => {
						const s = index.byId.get(id)
						if (s === undefined) {
							return false
						}
						const parent = s.parent ?? null
						if (isBoard(s)) {
							return false
						}
						if (parent === null) {
							return true
						}
						const p = index.byId.get(parent)
						return (
							p !== undefined && isBoard(p) && p.layout === undefined && p.componentSet !== true
						)
					})
					const leaving = movable.filter((id) => (index.byId.get(id)?.parent ?? null) !== g.drop)
					if (leaving.length > 0) {
						changes.push(reparent(leaving, g.drop, null))
					}
					return { model: done, events: [change(changes)] }
				}
				case "Resizing": {
					if (
						g.to.x === g.from.x &&
						g.to.y === g.from.y &&
						g.to.w === g.from.w &&
						g.to.h === g.from.h
					) {
						return { model: done, events: [] }
					}
					return {
						model: { ...done, dropped: hold(props, index, g) },
						events: [change(resizing(props, g))],
					}
				}
				case "Rotating":
					return g.angle === g.from
						? { model: done, events: [] }
						: {
								model: { ...done, dropped: hold(props, index, g) },
								events: [change(rotateChanges(props.shapes, g))],
							}
				case "Marquee": {
					const area = boxFromPoints(g.start, g.current)
					if (area.w * m.camera.zoom < DRAG_PX && area.h * m.camera.zoom < DRAG_PX) {
						if (g.onRest?._tag === "Pick") {
							// the container the press began on: a click picks it
							const picked = message.shift ? [...props.selection, g.onRest.id] : [g.onRest.id]
							return { model: done, events: [requestSelect(picked)] }
						}
						return {
							model: g.onRest === null ? done : { ...done, unlocking: g.onRest.id },
							events: [],
						}
					}
					const hits = shapesIn(index, area, g.scope, props.marquee).map((s) => s.id)
					return {
						model: done,
						events: [requestSelect([...g.base, ...hits.filter((id) => !g.base.includes(id))])],
					}
				}
				case "Creating": {
					const kind = g.kind
					const id = idAt(0)
					const drag =
						Math.hypot(g.current.x - g.start.x, g.current.y - g.start.y) * m.camera.zoom > DRAG_PX
					let shape: Shape
					if (kind === "line" || kind === "arrow") {
						// a press without a drag on a whiteboard starts a line put down point by point
						if (!drag) {
							return props.sketch === undefined
								? { model: done, events: [] }
								: {
										model: {
											...m,
											gesture: {
												_tag: "Pointing",
												kind,
												start: g.start,
												from: g.from,
												points: [],
												on: null,
												current: g.start,
												to: null,
											},
										},
										events: [],
									}
						}
						const [from, to] = endsApart(
							index,
							LOOSE,
							{ x: g.start.x, y: g.start.y, ...g.from },
							{ x: g.current.x, y: g.current.y, ...g.to },
						)
						shape = newShape(props, kind, id, boxFromPoints(g.start, g.current), {
							from,
							to,
							route: props.drawStyle?.route ?? "straight",
						})
					} else if (kind === "image") {
						const image = props.image
						if (image === undefined || image === null) {
							return { model: done, events: [...nextTool(props.tool)] }
						}
						// a click places the picture at its size, up to 480 wide; a drag sets the size
						const scale = Math.min(1, 480 / Math.max(1, image.w))
						const w = Math.round(image.w * scale),
							h = Math.round(image.h * scale)
						const b = drag ? creatingBox(g) : box(g.start.x - w / 2, g.start.y - h / 2, w, h)
						shape = newShape(
							props,
							"image",
							id,
							{
								x: Math.round(b.x),
								y: Math.round(b.y),
								w: Math.max(1, Math.round(b.w)),
								h: Math.max(1, Math.round(b.h)),
							},
							{
								src: image.src,
								name: nextName(props.shapes, "image"),
								...(image.uploading === true && { uploading: true }),
							},
						)
					} else {
						const sizes: Partial<Record<ShapeKind, readonly [number, number]>> = {
							frame: [100, 100],
							rect: [100, 100],
							ellipse: [100, 100],
							diamond: [120, 100],
							text: [120, 24],
							sticky: [200, 200],
						}
						const [w, h] = sizes[kind] ?? [100, 100]
						// a click starts a whiteboard's text as wide as its words; a drag says how wide they run
						const across = Math.abs(g.current.x - g.start.x) * m.camera.zoom > DRAG_PX
						const b = drag
							? creatingBox(g)
							: kind === "text"
								? box(g.start.x, g.start.y - 12, w, h)
								: box(g.start.x - w / 2, g.start.y - h / 2, w, h)
						const made = {
							x: Math.round(b.x),
							y: Math.round(b.y),
							w: Math.max(1, Math.round(b.w)),
							h: Math.max(1, Math.round(b.h)),
						}
						shape =
							kind !== "text" || props.sketch === undefined
								? newShape(props, kind, id, made)
								: across
									? fitText(newShape(props, kind, id, made, { textBox: "wrap" }))
									: textAt(props, id, g.start)
					}
					const board = kind === "frame" ? null : boardAt(index, g.start, new Set())
					// default text reads on what it's placed on: light ink on a dark frame or shape
					if (kind === "text" && props.drawStyle === undefined && board !== null) {
						const under = [index.byId.get(board), ...(index.children.get(board) ?? [])].filter(
							(s): s is Shape => s !== undefined && s.kind !== "text" && containsPoint(s, g.start),
						)
						const fill = visiblePaints(under.at(-1)?.fills)[0]?.color
						if (fill !== undefined && !isLight(fill)) {
							shape = { ...shape, fills: [{ id: `${id}-f`, color: "#FFFFFF" }] }
						}
					}
					const changes: Array<CanvasChange> = [...createIn(index, shape, board)]
					// a whiteboard's frame lies behind what is on the board, and takes in what it is drawn around
					if (kind === "frame" && props.sketch !== undefined) {
						const behind = (index.children.get(null) ?? [])[0]
						if (behind !== undefined) {
							changes.push(reparent([id], null, behind.id))
						}
						const inside = framedBy(index, shape)
						if (inside.length > 0) {
							changes.push(reparent(inside, id))
						}
					}
					const next = { ...done, counter: m.counter + 1 }
					const words = kind === "text" || kind === "sticky"
					const events = [
						change(changes, words ? wordsGroup(id) : undefined),
						requestSelect([id]),
						...nextTool(props.tool),
					]
					if (words) {
						return { model: { ...next, editing: id, draft: "" }, events, focusDraft: true }
					}
					return { model: next, events }
				}
				case "Drawing": {
					if (g.points.length < 2) {
						return { model: done, events: [] }
					}
					const xs = g.points.map((q) => q[0]),
						ys = g.points.map((q) => q[1])
					const x = Math.floor(Math.min(...xs)),
						y = Math.floor(Math.min(...ys))
					const id = idAt(0)
					const highlight = props.tool === "highlighter"
					const shape = newShape(
						props,
						"draw",
						id,
						{
							x,
							y,
							w: Math.max(1, Math.ceil(Math.max(...xs)) - x),
							h: Math.max(1, Math.ceil(Math.max(...ys)) - y),
						},
						{
							points: g.points.map(([px, py]) => [round(px - x), round(py - y)] as const),
							...(g.pressures !== undefined &&
								!highlight && { pressures: g.pressures.map((each) => round(each, 2)) }),
							...(highlight && {
								highlight: true,
								strokeWidth: (props.drawStyle?.strokeWidth ?? 2) * 6,
								strokes: [{ id: `${id}-s`, color: "#FFD43B", opacity: 0.5 }],
							}),
						},
					)
					const board = boardAt(
						index,
						{ x: g.points[0]?.[0] ?? 0, y: g.points[0]?.[1] ?? 0 },
						new Set(),
					)
					return {
						model: { ...done, counter: m.counter + 1 },
						events: [change(createIn(index, shape, board))],
					}
				}
				case "Erasing":
					return {
						model: done,
						events:
							g.ids.length === 0
								? []
								: [
										change([
											{
												_tag: "Remove",
												ids: g.ids.filter(unlocked(index)),
											},
										]),
									],
					}
				case "Ending": {
					const moved = endChange(index, g)
					return { model: done, events: moved === null ? [] : [change([moved])] }
				}
				case "Growing":
					return none
				case "Cropping": {
					const picture = openPicture(g.id)
					if (picture === undefined) {
						return { model: done, events: [] }
					}
					if (g.drag === null) {
						return none
					}
					const moved =
						Math.hypot(g.drag.current.x - g.drag.start.x, g.drag.current.y - g.drag.start.y) *
							m.camera.zoom >
						DRAG_PX
					return {
						model: { ...m, gesture: { ...g, drag: null } },
						events: moved ? [change(cropChanges(props.shapes, picture, g.drag))] : [],
					}
				}
				case "LineEditing": {
					const line = openLine(g.id)
					if (line === undefined) {
						return { model: done, events: [] }
					}
					if (g.drag === null) {
						return none
					}
					const { what, moved } = g.drag
					// a point pressed and let go is the one picked, whatever else was
					if (!moved) {
						return {
							model: {
								...m,
								gesture: {
									...g,
									picked: what._tag === "Points" ? what.at.slice(0, 1) : [],
									drag: null,
								},
							},
							events: [],
						}
					}
					return {
						model: {
							...m,
							gesture: {
								...g,
								picked: what._tag === "Points" ? g.picked : [what.run + 1],
								drag: null,
							},
						},
						events: [change([lineChange(index, line, g.drag)])],
					}
				}
				case "Bending": {
					const line = bentLine(g.id)
					return {
						model: done,
						events:
							line === undefined || !g.drag.moved
								? []
								: [change([lineChange(index, line, g.drag)])],
					}
				}
				case "Linking":
					return {
						model: done,
						events:
							g.to === null ? [] : [CanvasViewportEvents.RequestedLink({ from: g.from, to: g.to })],
					}
				case "Lasering": {
					const last = g.points.at(-1)
					return {
						model: { ...done, trail: g.points },
						events:
							props.reportPointer === true && last !== undefined
								? [
										CanvasViewportEvents.MovedPointer({
											x: round(last[0]),
											y: round(last[1]),
											laser: false,
										}),
									]
								: [],
						fadeTrail: true,
					}
				}
			}
			return none
		}
		case "CancelledPointer": {
			const g = m.gesture
			// what a carried drag already moved stays moved, whatever took the pointer back — a pinch
			// taking over, or the browser. A press that never left its place is given up.
			if (g._tag !== "Moving" || !g.started) {
				return { model: { ...m, gesture: idle }, events: [] }
			}
			return {
				model: { ...m, gesture: idle },
				events: [change([moveChanges(props.shapes, topmost(index, g.ids), g.dx, g.dy)])],
			}
		}
		case "FadedTrail":
			return { model: { ...m, trail: [] }, events: [] }
		case "PressedKey": {
			const k = message.key
			const g = m.gesture
			// words just opened take the caret a moment later: a key pressed in that moment reaches the
			// canvas, and is the words' own, never the canvas's: a letter or a space is one of their
			// first letters (not a tool key, not the hand), Backspace takes the one before, and Escape
			// ends them as it does in the field. On a busy page a letter may arrive after letters typed
			// into the field once it had the caret, so it goes after the letters that came this way
			// before it, not at the end
			if (m.editing !== null) {
				if (k === "Escape" && !message.repeat) {
					return finishDraft()
				}
				const at = m.lead ?? 0
				if (k === "Backspace" && !message.mod && !message.alt) {
					return at === 0
						? none
						: {
								model: { ...m, draft: m.draft.slice(0, at - 1) + m.draft.slice(at), lead: at - 1 },
								events: [],
							}
				}
				if (Array.from(k).length !== 1 || message.mod || message.alt || message.repeat) {
					return none
				}
				return {
					model: { ...m, draft: m.draft.slice(0, at) + k + m.draft.slice(at), lead: at + k.length },
					events: [],
				}
			}
			if (k === " ") {
				return m.space ? none : { model: { ...m, space: true }, events: [] }
			}
			// a modifier pressed mid-drag changes the gesture now, not at the next move
			if (MODIFIER_KEYS.has(k) && m.pointer !== null && KEYED_DRAGS.has(g._tag)) {
				return toldAgain(props, m, m.pointer, message)
			}
			if (k === "Alt") {
				return { model: { ...m, alt: true }, events: [] }
			}
			const ids = props.selection
			const shortcut = `${message.mod ? "mod+" : ""}${message.alt ? "alt+" : ""}${message.shift ? "shift+" : ""}${k.toLowerCase()}`
			if (g._tag === "Pointing" && (k === "Escape" || k === "Enter")) {
				return finishPoints(g)
			}
			if (g._tag === "Penning" && (k === "Escape" || k === "Enter")) {
				return finishPath(g.nodes, false)
			}
			if (g._tag === "Cropping") {
				// Escape gives up a drag under way, and then the cropping
				if (k === "Escape" || k === "Enter") {
					return {
						model: { ...m, gesture: g.drag === null ? idle : { ...g, drag: null } },
						events: [],
					}
				}
				if (
					g.drag !== null ||
					(shortcut !== "mod+z" && shortcut !== "mod+shift+z" && shortcut !== "mod+y")
				) {
					return none
				}
				return {
					model: m,
					events: [
						shortcut === "mod+z"
							? CanvasViewportEvents.RequestedUndo()
							: CanvasViewportEvents.RequestedRedo(),
					],
				}
			}
			if (g._tag === "LineEditing") {
				if (k === "Escape" || k === "Enter") {
					return { model: { ...m, gesture: idle }, events: [] }
				}
				const line = openLine(g.id)
				if ((k === "Backspace" || k === "Delete") && line !== undefined && g.drag === null) {
					const rest = without(line, g.picked)
					return rest === null
						? none
						: { model: { ...m, gesture: { ...g, picked: [] } }, events: [change([rest])] }
				}
				// the steps can be gone through with the line open; its points may then be others
				if (
					g.drag !== null ||
					(shortcut !== "mod+z" && shortcut !== "mod+shift+z" && shortcut !== "mod+y")
				) {
					return none
				}
				return {
					model: { ...m, gesture: { ...g, picked: [] } },
					events: [
						shortcut === "mod+z"
							? CanvasViewportEvents.RequestedUndo()
							: CanvasViewportEvents.RequestedRedo(),
					],
				}
			}
			if (g._tag === "PathEditing") {
				if (k === "Escape" || k === "Enter") {
					return { model: { ...m, gesture: idle }, events: [] }
				}
				// Delete takes the node last pressed; a path keeps at least two
				const e = editablePath(g.id)
				if (
					(k === "Backspace" || k === "Delete") &&
					e !== undefined &&
					g.active !== null &&
					e.path.nodes.length > 2
				) {
					return {
						model: { ...m, gesture: { ...g, active: null } },
						events: [
							commitPath(
								e,
								e.path.nodes.filter((_, i) => i !== g.active),
							),
						],
					}
				}
				return none
			}
			if (k === "Escape") {
				if (g._tag !== "Idle") {
					return { model: { ...m, gesture: idle }, events: [] }
				}
				if (props.tool !== "select") {
					return { model: m, events: [CanvasViewportEvents.RequestedTool({ tool: "select" })] }
				}
				const parents = [...new Set(ids.map((id) => index.byId.get(id)?.parent ?? null))].filter(
					(x): x is string => {
						const s = x === null ? undefined : index.byId.get(x)
						return s !== undefined && !isBoard(s)
					},
				)
				if (parents.length > 0) {
					return {
						model: { ...m, scope: index.byId.get(parents[0] ?? "")?.parent ?? null },
						events: [requestSelect(parents)],
					}
				}
				return { model: { ...m, scope: null }, events: ids.length > 0 ? [requestSelect([])] : [] }
			}
			if (
				props.sketch !== undefined &&
				KEY_SIDES[k] !== undefined &&
				!message.shift &&
				message.mod !== message.alt &&
				ids.length === 1
			) {
				const side = KEY_SIDES[k],
					from = index.byId.get(ids[0] ?? "")
				// Mod and an arrow key joins a new step on that side; again, one more beside it
				if (
					message.mod &&
					edit &&
					from !== undefined &&
					isStep(from) &&
					!isLocked(index, from) &&
					(g._tag === "Idle" || g._tag === "Growing")
				) {
					if (message.repeat) {
						return none
					}
					const growing = {
						_tag: "Growing" as const,
						from: from.id,
						side,
						count: g._tag === "Growing" && g.from === from.id && g.side === side ? g.count + 1 : 1,
					}
					const steps = grownSteps(props, index, growing, (n) => `grown-${n}`).filter(
						(s) => !isConnector(s),
					)
					return seeing({ ...m, gesture: growing }, union(steps))
				}
				// Alt and an arrow key goes to the step that way
				const next =
					message.alt && g._tag === "Idle" && from !== undefined
						? stepToward(index, from.id, side)
						: undefined
				if (next === null) {
					return none
				}
				const nextShape = next === undefined ? undefined : index.byId.get(next)
				if (next !== undefined && nextShape !== undefined) {
					const seen = seeing(m, boundsOf(index, nextShape))
					return { ...seen, events: [requestSelect([next]), ...seen.events] }
				}
			}
			if (g._tag !== "Idle") {
				return none
			}
			// Enter with a tool that a click places something with places it in the middle of the view, clear
			// of what was placed there before; a line needs two places, so its tool waits for the pointer
			const placing = props.tool ?? "select"
			if (
				shortcut === "enter" &&
				// a tool kept picked leaves what it just drew picked: Enter is that shape's then
				ids.length === 0 &&
				edit &&
				!message.repeat &&
				editTools.has(placing) &&
				isShapeKind(placing) &&
				placing !== "line" &&
				placing !== "arrow"
			) {
				const at = clearOf(props.shapes, {
					x: Math.round(view.x + view.w / 2),
					y: Math.round(view.y + view.h / 2),
				})
				const pressed: CanvasViewportModel = {
					...m,
					gesture: {
						_tag: "Creating",
						kind: placing,
						start: at,
						current: at,
						centred: false,
						from: null,
						to: null,
					},
				}
				const { x, y } = toScreen(m.camera, at)
				return reduce(
					props,
					pressed,
					CanvasViewportMessage.ReleasedPointer({ x, y, shift: false, alt: false, mod: false }),
				)
			}
			// with nothing picked it picks the first, and Tab goes on from there
			if (shortcut === "enter" && placing === "select" && ids.length === 0) {
				const first = (index.children.get(m.scope) ?? []).find(
					(s) => !isHidden(index, s) && !isLocked(index, s),
				)
				if (first === undefined) {
					return none
				}
				const seen = seeing(m, boundsOf(index, first))
				return { ...seen, events: [requestSelect([first.id]), ...seen.events] }
			}
			// Enter on one picked bare shape starts its words, as a double-click on it does
			if (shortcut === "enter" && ids.length === 1) {
				const shape = index.byId.get(ids[0] ?? "")
				const labelled =
					shape === undefined
						? null
						: startLabel(
								shape,
								(index.children.get(shape.id) ?? []).filter((c) => c.kind === "text").length,
								m,
							)
				if (labelled !== null) {
					return labelled
				}
			}
			const only = ids.length === 1 ? ids[0] : undefined
			if (shortcut === "enter" && only !== undefined && openPicture(only) !== undefined) {
				return startCrop(only)
			}
			if (shortcut === "mod+enter" && only !== undefined && openLine(only) !== undefined) {
				return startLineEdit(only)
			}
			switch (shortcut) {
				case "shift+0":
				case "mod+0":
					return moved(zoomCenter(1))
				case "shift+1": {
					const c = fit("all")
					return c === null ? none : moved(c)
				}
				case "shift+2":
				case "shift+3": {
					const c = fit("selection")
					return c === null ? none : moved(c)
				}
				// the picked words' size a step down or up, as Mod+Shift+< and > do in the words themselves
				case "mod+shift+<":
				case "mod+shift+>": {
					const by = shortcut.endsWith(">") ? 1 : -1
					const sized = ids.flatMap((id) => {
						const shape = index.byId.get(id)
						const patched =
							shape !== undefined && (shape.kind === "text" || shape.kind === "sticky")
								? textFormatPatch(shape, { _tag: "Size", by })
								: null
						return patched === null ? [] : [{ id, patch: patched }]
					})
					return !edit || sized.length === 0
						? none
						: { model: m, events: [change([patch(sized)], `text-size-${ids.join(",")}`)] }
				}
				case "mod+=":
				case "mod++":
				case "mod+shift+=":
				case "mod+shift++":
					return moved(zoomCenter(stepZoom(m.camera.zoom, 1)))
				case "mod+-":
					return moved(zoomCenter(stepZoom(m.camera.zoom, -1)))
				case "mod+'":
					return props.gridChoice === true
						? {
								model: m,
								events: [
									CanvasViewportEvents.RequestedGrid({ shown: props.background === "plain" }),
								],
							}
						: none
				case "alt+s":
					return props.snapChoice === true
						? {
								model: m,
								events: [CanvasViewportEvents.RequestedSnap({ on: props.snap === false })],
							}
						: none
				case "mod+z":
					return { model: m, events: edit ? [CanvasViewportEvents.RequestedUndo()] : [] }
				case "mod+shift+z":
				case "mod+y":
					return { model: m, events: edit ? [CanvasViewportEvents.RequestedRedo()] : [] }
				case "mod+c":
					return ids.length === 0
						? none
						: { model: m, events: [CanvasViewportEvents.RequestedCopy({ ids })] }
				case "mod+x":
					return ids.length === 0 || !edit
						? none
						: { model: m, events: [CanvasViewportEvents.RequestedCut({ ids })] }
				case "mod+v":
					return edit
						? { model: m, events: [CanvasViewportEvents.RequestedPaste(pasteUnder(props, m))] }
						: none
				case "mod+a": {
					const all = marqueeCandidates(index, m.scope).map((s) => s.id)
					// in a single board, Mod+A picks its contents
					const inBoard =
						m.scope === null && ids.length > 0
							? (index.byId.get(ids[0] ?? "")?.parent ?? null)
							: m.scope
					const scoped =
						inBoard !== null && index.byId.has(inBoard)
							? marqueeCandidates(index, inBoard).map((s) => s.id)
							: all
					return { model: m, events: [requestSelect(scoped)] }
				}
			}
			if (k === "Enter" && !message.mod) {
				if (message.shift) {
					const parents = [...new Set(ids.map((id) => index.byId.get(id)?.parent ?? null))].filter(
						(x): x is string => x !== null,
					)
					if (parents.length === 0) {
						return none
					}
					return {
						model: { ...m, scope: index.byId.get(parents[0] ?? "")?.parent ?? null },
						events: [requestSelect(parents)],
					}
				}
				if (ids.length === 1) {
					const s = index.byId.get(ids[0] ?? "")
					if (s === undefined) {
						return none
					}
					if (s.kind === "path") {
						return startPathEdit(s.id)
					}
					if (
						s.kind === "text" ||
						s.kind === "sticky" ||
						(!isContainer(s) &&
							(index.children.get(s.id) ?? []).filter((c) => c.kind === "text").length === 1) ||
						(isConnector(s) && props.sketch !== undefined)
					) {
						return startEditing(s.id)
					}
					const kids = (index.children.get(s.id) ?? [])
						.filter((c) => !isHidden(index, c))
						.map((c) => c.id)
					return kids.length === 0
						? none
						: { model: { ...m, scope: s.id }, events: [requestSelect(kids)] }
				}
				return none
			}
			// Tab and Shift+Tab step through the selection's siblings, in layer order
			if (k === "Tab" && ids.length > 0 && !message.mod && !message.alt) {
				const first = index.byId.get(ids[0] ?? "")
				const siblings =
					first === undefined
						? []
						: (index.children.get(first.parent ?? null) ?? []).filter(
								(s) => !isHidden(index, s) && !isLocked(index, s),
							)
				const at = siblings.findIndex((s) => s.id === first?.id)
				if (siblings.length < 2 || at < 0) {
					return none
				}
				const next = siblings[(at + (message.shift ? -1 : 1) + siblings.length) % siblings.length]
				if (next === undefined) {
					return none
				}
				const seen = seeing(m, boundsOf(index, next))
				return { ...seen, events: [requestSelect([next.id]), ...seen.events] }
			}
			if (!edit) {
				const tool = keysFor(props)[shortcut]
				if (!message.mod && !message.alt && tool !== undefined) {
					if (
						tool === "select" ||
						tool === "hand" ||
						(tool === "comment" && canComment(props)) ||
						tool === "laser"
					) {
						return { model: m, events: [CanvasViewportEvents.RequestedTool({ tool })] }
					}
				}
				return none
			}
			// Alt+A, D, H, W, S, V align the selection, or one layer in its frame; Alt+Shift+H, V space three or more evenly
			// (before the arrows: Mod+Shift+an arrow aligns, and the arrows alone nudge)
			const edge = alignKeys[shortcut]
			if (edge !== undefined || shortcut === "alt+shift+h" || shortcut === "alt+shift+v") {
				const arranged =
					edge !== undefined
						? alignChanges(props.shapes, ids, edge)
						: distributeChanges(props.shapes, ids, shortcut === "alt+shift+h" ? "x" : "y")
				return arranged.length === 0 ? none : { model: m, events: [change(arranged)] }
			}
			if (k.startsWith("Arrow") && ids.length > 0) {
				const step = props.snapGrid ?? (message.shift ? (props.sketch === undefined ? 10 : 5) : 1)
				// physical arrows: they nudge shapes in canvas coordinates, which run left to right in every direction
				const dx = k === "ArrowLeft" ? -step : k === "ArrowRight" ? step : 0
				const dy = k === "ArrowUp" ? -step : k === "ArrowDown" ? step : 0
				// in an auto-layout frame, an arrow along its direction moves them a place in its order
				const reorder = flowStep(index, ids, dx, dy)
				if (reorder !== null) {
					return { model: m, events: reorder.length === 0 ? [] : [change(reorder)] }
				}
				return { model: m, events: [change([moveChanges(props.shapes, ids, dx, dy)], "nudge")] }
			}
			const command = commandKeys[shortcut]
			if (command !== undefined) {
				return ids.length === 0
					? none
					: { model: m, events: [CanvasViewportEvents.RequestedCommand({ command })] }
			}
			if (!message.mod && !message.alt && !message.repeat) {
				const tool = keysFor(props)[shortcut]
				if (tool !== undefined) {
					return { model: m, events: [CanvasViewportEvents.RequestedTool({ tool })] }
				}
			}
			return none
		}
		case "ReleasedKey":
			if (message.key === " ") {
				return {
					model: { ...m, space: false, gesture: m.gesture._tag === "Panning" ? idle : m.gesture },
					events: [],
				}
			}
			if (message.key === "Alt") {
				return { model: { ...m, alt: false }, events: [] }
			}
			// let go mid-drag, a modifier changes the gesture the same way
			if (MODIFIER_KEYS.has(message.key) && m.pointer !== null && KEYED_DRAGS.has(m.gesture._tag)) {
				return toldAgain(props, m, m.pointer, message)
			}
			if ((message.key === "Meta" || message.key === "Control") && m.gesture._tag === "Growing") {
				return finishGrowing(m.gesture)
			}
			return none
		case "BlurredWindow": {
			// let go over another window, a key is not heard here: Space, Alt and Meta are let go now
			let result: Result = none
			for (const key of [" ", "Alt", "Meta"]) {
				const released = reduce(
					props,
					result.model,
					CanvasViewportMessage.ReleasedKey({ key, shift: false, alt: false, mod: false }),
				)
				result = { ...released, events: [...result.events, ...released.events] }
			}
			return result
		}
		case "UpdatedDraft":
			return { model: { ...m, draft: message.text }, events: [] }
		case "FinishedDraft":
			return m.holdDraft ? none : finishDraft()
		case "PausedDraft": {
			// SEEN on the live board: words typed with the caret still in them were lost by a reload.
			// A pause keeps them as a change like any other, so whoever saves the board saves them;
			// the caret stays. Older words (the typing went on) and no words at all keep nothing
			const shape = m.editing === message.id ? index.byId.get(message.id) : undefined
			if (shape === undefined || m.draft !== message.text || message.text.trim() === "") {
				return none
			}
			return { model: m, events: written(shape, message.text) }
		}
		case "PressedDraftKey": {
			// a frame's title is one line: Enter ends it
			const titled = m.editing !== null && index.byId.get(m.editing)?.kind === "frame"
			if (message.key === "Escape" || (message.key === "Enter" && (message.mod || titled))) {
				return finishDraft()
			}
			const action = !message.mod
				? undefined
				: (
						{
							b: { _tag: "Bold" },
							i: { _tag: "Italic" },
							u: { _tag: "Underline" },
							"<": { _tag: "Size", by: -1 },
							">": { _tag: "Size", by: 1 },
						} as const
					)[message.key.toLowerCase()]
			return action === undefined
				? none
				: reduce(props, m, CanvasViewportMessage.PickedTextFormat({ action }))
		}
		case "PressedTextBar":
			return m.editing === null ? none : { model: { ...m, holdDraft: true }, events: [] }
		case "PickedTextFormat": {
			const shape = m.editing === null ? undefined : index.byId.get(m.editing)
			const next = { ...m, holdDraft: false }
			const p = shape === undefined || !edit ? null : textFormatPatch(shape, message.action)
			// steps of the size in a row are one undo step
			return {
				model: next,
				events:
					p === null || shape === undefined
						? []
						: [
								change(
									[patch([{ id: shape.id, patch: p }])],
									message.action._tag === "Size" ? `text-size-${shape.id}` : undefined,
								),
							],
			}
		}
		case "ClickedZoomIn":
			return moved(zoomCenter(stepZoom(m.camera.zoom, 1)))
		case "ClickedZoomOut":
			return moved(zoomCenter(stepZoom(m.camera.zoom, -1)))
		case "PickedZoom": {
			if (message.value === "grid") {
				return props.gridChoice === true
					? {
							model: m,
							events: [CanvasViewportEvents.RequestedGrid({ shown: props.background === "plain" })],
						}
					: none
			}
			if (message.value === "in") {
				return moved(zoomCenter(stepZoom(m.camera.zoom, 1)))
			}
			if (message.value === "out") {
				return moved(zoomCenter(stepZoom(m.camera.zoom, -1)))
			}
			if (message.value === "fit" || message.value === "selection") {
				const c = fit(message.value === "fit" ? "all" : "selection")
				return c === null ? none : moved(c)
			}
			const zoom = Number(message.value)
			return Number.isFinite(zoom) && zoom > 0 ? moved(zoomCenter(zoom)) : none
		}
		case "ClickedUnlock":
			return index.byId.get(message.id)?.locked !== true || !edit
				? none
				: {
						model: { ...m, unlocking: null },
						events: [
							change([patch([{ id: message.id, patch: { locked: false } }])]),
							requestSelect([message.id]),
						],
					}
		case "ClickedPin":
			return { model: m, events: [CanvasViewportEvents.RequestedOpenPin({ id: message.id })] }
		case "DroppedImage": {
			if (!edit || mode !== "design") {
				return none
			}
			const p = message.at
				? world(message.x, message.y)
				: (under ?? { x: view.x + view.w / 2, y: view.y + view.h / 2 })
			// at its own size, unless that's larger than its share of the view
			const share = props.pictureShare ?? 0.8
			const k = Math.min(1, (view.w * share) / message.w, (view.h * share) / message.h)
			const w = Math.max(1, Math.round(message.w * k)),
				h = Math.max(1, Math.round(message.h * k))
			const step = message.index * 24
			const at = { x: Math.round(p.x - w / 2 + step), y: Math.round(p.y - h / 2 + step) }
			const id = idAt(0)
			const board = boardAt(index, p, new Set())
			const uploading = message.preview !== undefined
			const shape = newShape(
				props,
				"image",
				id,
				{ ...at, w, h },
				{
					name: message.name,
					src: message.src,
					...(uploading && { uploading: true }),
				},
			)
			const upload =
				message.preview === undefined
					? []
					: [
							CanvasViewportEvents.RequestedUpload({
								id,
								name: message.name,
								size: message.preview.size,
								type: message.preview.type,
								preview: message.src,
							}),
						]
			return {
				model: { ...m, counter: m.counter + 1 },
				events: [change(createIn(index, shape, board)), requestSelect([id]), ...upload],
			}
		}
		case "DroppedFile":
			return edit
				? {
						model: m,
						events: [
							CanvasViewportEvents.RequestedFile({ uri: message.uri, x: message.x, y: message.y }),
						],
					}
				: none
		case "LetGoOfDrop":
			return m.dropped === undefined || m.dropped === null
				? none
				: { model: { ...m, dropped: null }, events: [] }
		case "PastedLayers": {
			if (!edit) {
				return none
			}
			if (under !== null && message.x === undefined) {
				return {
					model: m,
					events: [
						CanvasViewportEvents.RequestedPaste({
							shapes: message.shapes,
							...pasteUnder(props, m),
							...(message.source !== undefined && { source: message.source }),
						}),
					],
				}
			}
			// layers from outside a canvas (an SVG) land in the middle of what's in view
			const at =
				message.x !== undefined && message.y !== undefined
					? world(message.x, message.y)
					: { x: view.x + view.w / 2, y: view.y + view.h / 2 }
			// layers copied on a canvas keep their place, unless that place is out of view here (copied
			// on another board, or this one has moved on): then they land in the middle too, in sight
			const pasted = new Set(message.shapes.map((s) => s.id))
			const area = union(
				message.shapes
					.filter((s) => !pasted.has(s.parent ?? ""))
					.map((s) => box(s.x, s.y, s.w, s.h)),
			)
			if (
				props.sketch !== undefined &&
				message.outside === true &&
				message.x === undefined &&
				area !== null
			) {
				// Automatic imports fill the first gap to the right. Explicit drops keep their target.
				const occupied = (index.children.get(null) ?? [])
					.filter((s) => !isHidden(index, s))
					.map((s) => boundsOf(index, s))
					.sort((a, b) => a.x - b.x)
				let placed = box(at.x - area.w / 2, at.y - area.h / 2, area.w, area.h)
				for (const other of occupied) {
					if (intersects(placed, other)) {
						placed = box(other.x + other.w + 32, placed.y, area.w, area.h)
					}
				}
				const camera = bringIntoView(m.camera, placed, m.size, insets)
				const next = camera === null ? none : moved(camera)
				return {
					model: next.model,
					events: [
						...next.events,
						CanvasViewportEvents.RequestedPaste({
							shapes: message.shapes,
							at: { ...center(placed), into: null },
							...(message.source !== undefined && { source: message.source }),
						}),
					],
				}
			}
			const shapes =
				message.outside === true || (area !== null && !intersects(area, view))
					? centeredOn(message.shapes, at)
					: message.shapes
			return {
				model: m,
				events: [
					CanvasViewportEvents.RequestedPaste({
						shapes,
						...(message.source !== undefined && { source: message.source }),
					}),
				],
			}
		}
		case "PastedText": {
			if (!edit) {
				return none
			}
			if (props.clipboardBehind === true) {
				return { model: m, events: [CanvasViewportEvents.RequestedPaste(pasteUnder(props, m))] }
			}
			const size = 16
			const lines = message.text.split("\n")
			const w = Math.round(
				Math.min(480, Math.max(40, Math.max(...lines.map((l) => l.length)) * size * 0.55)),
			)
			const h = Math.round(lines.length * size * 1.4)
			const p = under ?? { x: view.x + view.w / 2, y: view.y + view.h / 2 }
			const id = idAt(0)
			const board = boardAt(index, p, new Set())
			const extra = { text: message.text }
			const shape =
				props.sketch === undefined
					? newShape(
							props,
							"text",
							id,
							{ x: Math.round(p.x - w / 2), y: Math.round(p.y - h / 2), w, h },
							extra,
						)
					: pastedText(
							newShape(props, "text", id, box(p.x, p.y, 1, 1), { ...extra, textBox: "hug" }),
							p,
						)
			return {
				model: { ...m, counter: m.counter + 1 },
				events: [change(createIn(index, shape, board)), requestSelect([id])],
			}
		}
		case "AskedPaste": {
			if (!edit) {
				return none
			}
			const asked = pastedFrom(
				props,
				{
					...m,
					// the pointer is over a menu or a window by now: a paste from the canvas's menu goes where that was opened
					pointer:
						message.menu === true && m.menuAt !== null && m.menuAt !== undefined
							? { at: m.menuAt, by: m.pointer?.by ?? "mouse" }
							: null,
					menuAt: null,
				},
				message.what,
			)
			return { ...asked, model: { ...asked.model, pointer: m.pointer } }
		}
		case "OpenedMenu": {
			if (props.tool !== "select") {
				return none
			}
			if (message.held === true && m.gesture._tag !== "Idle" && m.gesture._tag !== "PathEditing") {
				return reduce(props, { ...m, gesture: idle }, message)
			}
			if (m.gesture._tag !== "Idle") {
				return none
			}
			// the menu is asked where it was opened, not where the pointer last was heard of
			const opened = { ...m, menuAt: world(message.x, message.y) }
			const landed = aimAt(
				{ x: message.x, y: message.y },
				{ mod: message.mod, by: message.held === true ? "touch" : "mouse", withoutHandles: true },
			)
			// a layer outside the selection becomes it; one inside keeps the whole selection; the page clears it
			// a press inside a selected layer, a board's empty area too, is for the selection
			if (landed._tag === "Selection") {
				const under = landed.leaf === null ? undefined : index.byId.get(landed.leaf)
				const held =
					under === undefined
						? undefined
						: [under, ...ancestorsOf(index, under.id)].find((s) => props.selection.includes(s.id))
				const target = held?.id ?? props.selection[0] ?? null
				return { model: opened, events: [CanvasViewportEvents.RequestedMenu({ target })] }
			}
			const leaf = landed._tag === "Shape" ? index.byId.get(landed.leaf) : undefined
			const held =
				leaf === undefined
					? undefined
					: [leaf, ...ancestorsOf(index, leaf.id)].find((s) => props.selection.includes(s.id))
			if (held !== undefined) {
				return { model: opened, events: [CanvasViewportEvents.RequestedMenu({ target: held.id })] }
			}
			const pick = pickOf(landed)
			const menu = CanvasViewportEvents.RequestedMenu({ target: pick })
			if (pick === null) {
				return {
					model: opened,
					events: props.selection.length === 0 ? [menu] : [requestSelect([]), menu],
				}
			}
			return {
				model: opened,
				events: props.selection.includes(pick) ? [menu] : [requestSelect([pick]), menu],
			}
		}
		case "ReviewedProposal":
			return (props.proposals ?? []).includes(message.id) && edit
				? {
						model: m,
						events: [CanvasViewportEvents.RequestedReview({ id: message.id, keep: message.keep })],
					}
				: none
		case "PressedMinimap": {
			const all = union((index.children.get(null) ?? []).map((s) => boundsOf(index, s)))
			if (all === null) {
				return none
			}
			const pad = minimapFrame(all)
			const point = { x: pad.x + message.x * pad.w, y: pad.y + message.y * pad.h }
			return moved(centerOn(m.camera, point, m.size))
		}
		case "PickedShapes":
			return { model: m, events: [requestSelect(message.ids.filter((id) => index.byId.has(id)))] }
		case "PickedCommand":
			return edit
				? {
						model: m,
						events: [CanvasViewportEvents.RequestedCommand({ command: message.command })],
					}
				: none
		case "NudgedSelection": {
			if (!edit || props.selection.length === 0) {
				return none
			}
			const reorder = flowStep(index, props.selection, message.dx, message.dy)
			if (reorder !== null) {
				return { model: m, events: reorder.length === 0 ? [] : [change(reorder)] }
			}
			return {
				model: m,
				events: [change([moveChanges(props.shapes, props.selection, message.dx, message.dy)])],
			}
		}
		case "AddedShape": {
			const decoded = Schema.decodeUnknownOption(Shape.fields.kind)(message.kind)
			if (!edit || decoded._tag === "None") {
				return none
			}
			const id = idAt(0)
			const shape = newShape(
				props,
				decoded.value,
				id,
				{ x: message.x, y: message.y, w: message.w, h: message.h },
				{
					...(message.text !== undefined && { text: message.text }),
					...(message.parent !== undefined &&
						index.byId.has(message.parent) && { parent: message.parent }),
				},
			)
			return {
				model: { ...m, counter: m.counter + 1 },
				events: [change([create([shape])]), requestSelect([id])],
			}
		}
	}
}

// --- preview and agent ----------------------------------------------------------------------------

/** An angle in degrees, between -180 and 180. */
const wrapAngle = (a: number) => round((((a % 360) + 540) % 360) - 180, 1)

/**
 * What a turn does: one layer takes the new angle in place; several turn together about the middle
 * of their box, each moving round it (by whole pixels) and turning as much.
 */
export const rotateChanges = (
	shapes: ReadonlyArray<Shape>,
	g: Extract<Gesture, { _tag: "Rotating" }>,
): ReadonlyArray<CanvasChange> => {
	const [only] = g.ids
	return onTheBoard(shapes, g.ids, (scene) =>
		only !== undefined && !turnsTogether(indexScene(shapes), g)
			? [patch([{ id: only, patch: { rotation: g.angle } }])]
			: turnedTogether(scene, g),
	)
}

/** Whether a turn is of several shapes, or of a group: each goes round, and none of them is the box. */
export const turnsTogether = (
	index: SceneIndex,
	g: Extract<Gesture, { _tag: "Rotating" }>,
): boolean => g.ids.length > 1 || index.byId.get(g.ids[0] ?? "")?.kind === "group"

const turnedTogether = (
	shapes: ReadonlyArray<Shape>,
	g: Extract<Gesture, { _tag: "Rotating" }>,
): ReadonlyArray<CanvasChange> => {
	const index = indexScene(shapes)
	const by = g.angle - g.from
	return g.ids.flatMap((id) => {
		const s = index.byId.get(id)
		if (s === undefined) {
			return []
		}
		if (isConnector(s)) {
			// its ends and its turns go round: an end on a shape stays on it
			const round = (p: Point) => whole(rotatePoint(p, g.origin, by))
			const from = s.from ?? { x: s.x, y: s.y },
				to = s.to ?? { x: s.x + s.w, y: s.y + s.h }
			const { points, ...placed } = placeLine(
				{ ...from, ...round(from) },
				{ ...to, ...round(to) },
				(connectorVia(s) ?? []).map(round),
			)
			return [patch([{ id, patch: { ...placed, ...(points.length > 0 && { points }) } }])]
		}
		const c = center(box(s.x, s.y, s.w, s.h))
		const to = rotatePoint(c, g.origin, by)
		return [
			moveChanges(shapes, [id], Math.round(to.x - c.x), Math.round(to.y - c.y)),
			patch([{ id, patch: { rotation: wrapAngle((s.rotation ?? 0) + by) } }]),
		]
	})
}

/** What a resize changes: each box, and on a whiteboard the words in the texts it sizes. */
const resizing = (
	props: CanvasViewportProps,
	g: Extract<Gesture, { readonly _tag: "Resizing" }>,
): ReadonlyArray<CanvasChange> => {
	const to = { ...g.to, w: Math.max(1, g.to.w), h: Math.max(1, g.to.h) }
	return onTheBoard(props.shapes, g.ids, (scene) => {
		const change = resizeChanges(scene, g.ids, g.from, to)
		if (props.sketch === undefined) {
			return [change]
		}
		const index = indexScene(scene)
		return [
			resizeWords(
				change,
				sizedTexts(index, g.ids),
				g.handle,
				g.from,
				to,
				g.ids.length === 1 && index.byId.get(g.ids[0] ?? "")?.kind === "text",
			),
		]
	})
}

/** What a drag of a picture's sides, or of the picture under them, changes. */
const cropChanges = (
	shapes: ReadonlyArray<Shape>,
	picture: Shape,
	drag: CropDrag,
): ReadonlyArray<CanvasChange> =>
	onTheBoard(shapes, [picture.id], (scene) => [
		patch(
			scene.flatMap((s) => (s.id === picture.id ? [{ id: s.id, patch: croppedBy(s, drag) }] : [])),
		),
	])

/** What a drop leaves on screen until the app answers: the preview of the gesture, and the shapes it started from. */
const hold = (
	props: CanvasViewportProps,
	index: SceneIndex,
	g: Gesture,
): CanvasViewportModel["dropped"] => {
	const shapes = [...previewOf(props, index, g).values()]
	return shapes.length === 0
		? null
		: { shapes, was: shapes.flatMap((s) => index.byId.get(s.id) ?? []) }
}

/** Whether each layer of a drop is still as the drop found it: the app hasn't answered yet. */
const waits = (index: SceneIndex, dropped: NonNullable<CanvasViewportModel["dropped"]>): boolean =>
	dropped.was.every((w) => {
		const now = index.byId.get(w.id)
		return now !== undefined && (now === w || JSON.stringify(now) === JSON.stringify(w))
	})

/**
 * The layers a gesture is changing, as they'd be now, by id. A drop that hasn't shown in the app's
 * shapes yet (`dropped`) counts too, while each of its layers is still as the drop found it.
 */
export const previewOf = (
	props: CanvasViewportProps,
	index: SceneIndex,
	g: Gesture,
	dropped?: CanvasViewportModel["dropped"],
): ReadonlyMap<string, Shape> => {
	const out = new Map<string, Shape>()
	if (g._tag === "Idle" && dropped !== undefined && dropped !== null && waits(index, dropped)) {
		for (const s of dropped.shapes) {
			out.set(s.id, s)
		}
	}
	const apply = (changes: ReadonlyArray<CanvasChange>) => {
		for (const c of changes) {
			if (c._tag === "Patch") {
				for (const p of c.patches) {
					const s = out.get(p.id) ?? index.byId.get(p.id)
					if (s !== undefined) {
						out.set(p.id, { ...s, ...p.patch })
					}
				}
			}
		}
	}
	if (g._tag === "Moving" && g.started && !g.duplicate) {
		apply([moveChanges(props.shapes, g.ids, g.dx, g.dy)])
	}
	if (g._tag === "Resizing") {
		apply(resizing(props, g))
	}
	if (g._tag === "Rotating") {
		apply(rotateChanges(props.shapes, g))
	}
	if (g._tag === "Ending") {
		const moved = endChange(index, g)
		if (moved !== null) {
			apply([moved])
		}
	}
	if ((g._tag === "LineEditing" || g._tag === "Bending") && g.drag?.moved === true) {
		const line = index.byId.get(g.id)
		if (line !== undefined) {
			apply([lineChange(index, line, g.drag)])
		}
	}
	if (g._tag === "Cropping" && g.drag !== null) {
		const picture = index.byId.get(g.id)
		if (picture !== undefined) {
			apply(cropChanges(props.shapes, picture, g.drag))
		}
	}
	if (g._tag === "Spacing") {
		// the frame lays its children out again as the value changes
		const frame = index.byId.get(g.id)
		if (frame !== undefined) {
			const before = new Map(props.shapes.map((s) => [s.id, s]))
			for (const s of applyChanges(props.shapes, [
				spacingChange(frame, g.handle, g.value, g.sides),
			])) {
				if (before.get(s.id) !== s) {
					out.set(s.id, s)
				}
			}
		}
	}
	// a shape changing under the pointer keeps its words wrapped and in place, as it will once let go
	// those changed so far: the labels fitted below join `out`, and are not fitted again
	const changed = [...out.values()]
	for (const shape of changed) {
		const label = labelOf(index, shape)
		if (label === undefined) {
			continue
		}
		for (const fitted of fitLabel(shape, out.get(label.id) ?? label)) {
			out.set(fitted.id, fitted)
		}
	}
	if (g._tag === "Erasing") {
		// what the eraser has crossed is faint until it is let go; a group has no look of its own, so it is what is in it
		const seen = (id: string): ReadonlyArray<string> =>
			index.byId.get(id)?.kind === "group"
				? (index.children.get(id) ?? []).flatMap((s) => seen(s.id))
				: [id]
		for (const id of g.ids.flatMap(seen)) {
			const s = index.byId.get(id)
			if (s !== undefined) {
				out.set(id, { ...s, opacity: (s.opacity ?? 1) * ERASED })
			}
		}
	}
	return out
}

const CanvasViewportDefinition = /* @__PURE__ */ Component.define({
	name: "CanvasViewport",
	props: CanvasViewportProps,
	model: CanvasViewportModel,
	message: CanvasViewportMessage,
	events: CanvasViewportEvents,
	// the browser's styles come from the cascade; native reads the theme its provider shares
	reads: { locale: localeSource, theme: themeSource },
	restore: (model) => ({
		...model,
		gesture: idle,
		hover: null,
		pointer: null,
		space: false,
		alt: false,
		editing: null,
		draft: "",
		holdDraft: false,
		trail: [],
		nonce: makeRequestNonce(),
		counter: 0,
		size: { w: 0, h: 0 },
		pendingReveal: null,
		dropped: null,
	}),
})

/** The canvas's logic: hosts finish it with their drawing and input (`Html.component`, `Native.component`). */
/** How long typing rests before the words so far are kept: a page that goes with the caret still in them loses only this last moment. */
const KEEP_TYPED_AFTER = "600 millis"

export const CanvasViewportLogic = /* @__PURE__ */ CanvasViewportDefinition.logic({
	init: () => ({
		camera: initialCamera,
		size: { w: 0, h: 0 },
		gesture: idle,
		hover: null,
		pointer: null,
		space: false,
		alt: false,
		scope: null,
		editing: null,
		draft: "",
		holdDraft: false,
		revealed: null,
		pendingReveal: null,
		trail: [],
		nonce: makeRequestNonce(),
		counter: 0,
	}),
	subscriptions: ($) => {
		const { reveal, show, editLine, cropPicture, follow, zoomTo, paste } = $.props
		return [
			// started over by each key, as the words change
			$.model.editing !== null &&
				Subscription.make(
					"CanvasViewport.draftPaused",
					`${$.model.editing}:${$.model.draft}`,
					() => {
						const id = $.model.editing ?? ""
						const text = $.model.draft
						return Stream.fromEffect(Effect.sleep(KEEP_TYPED_AFTER)).pipe(
							Stream.map(() => CanvasViewportMessage.PausedDraft({ id, text })),
						)
					},
				),
			reveal !== undefined &&
				reveal !== null &&
				Subscription.make("CanvasViewport.reveal", reveal, () =>
					Stream.make(CanvasViewportMessage.ChangedReveal({ reveal })),
				),
			show !== undefined &&
				show !== null &&
				$.model.size.w > 0 &&
				// not while a press is held: the view stays under the pointer through a drag
				$.model.gesture._tag === "Idle" &&
				Subscription.make("CanvasViewport.show", show, () =>
					Stream.make(CanvasViewportMessage.ChangedShow({ show })),
				),
			editLine !== undefined &&
				editLine !== null &&
				Subscription.make("CanvasViewport.editLine", editLine, () =>
					Stream.make(CanvasViewportMessage.AskedLineEdit({ id: editLine.split(":")[0] ?? "" })),
				),
			cropPicture !== undefined &&
				cropPicture !== null &&
				Subscription.make("CanvasViewport.crop", cropPicture, () =>
					Stream.make(CanvasViewportMessage.AskedCrop({ id: cropPicture.split(":")[0] ?? "" })),
				),
			follow !== undefined &&
				follow !== null &&
				$.model.size.w > 0 &&
				Subscription.make(
					"CanvasViewport.follow",
					`${follow.x},${follow.y},${follow.w},${follow.h}`,
					() => Stream.make(CanvasViewportMessage.ChangedFollow(follow)),
				),
			zoomTo !== undefined &&
				zoomTo !== null &&
				Subscription.make("CanvasViewport.zoomTo", String(zoomTo.ask), () =>
					Stream.make(CanvasViewportMessage.PickedZoom({ value: zoomTo.value })),
				),
			paste !== undefined &&
				paste !== null &&
				Subscription.make("CanvasViewport.paste", String(paste.ask), () =>
					Stream.make(
						CanvasViewportMessage.AskedPaste({
							what: paste.what,
							...(paste.menu === true && { menu: true }),
						}),
					),
				),
			$.model.dropped !== undefined &&
				$.model.dropped !== null &&
				Subscription.make(
					"CanvasViewport.drop",
					$.model.dropped.shapes.map((s) => s.id).join(),
					() =>
						Stream.fromEffect(
							Effect.as(Effect.sleep("3 seconds"), CanvasViewportMessage.LetGoOfDrop()),
						),
				),
			// answered: let go for good, or an undo back to what the drop found would show the drop again
			$.model.dropped !== undefined &&
				$.model.dropped !== null &&
				!waits(indexScene($.props.shapes), $.model.dropped) &&
				Subscription.make("CanvasViewport.answered", "drop", () =>
					Stream.make(CanvasViewportMessage.LetGoOfDrop()),
				),
			$.model.trail.length > 0 &&
				Subscription.make("CanvasViewport.fade", String($.model.trail.length), () =>
					Stream.fromEffect(
						Effect.as(Effect.sleep("700 millis"), CanvasViewportMessage.FadedTrail()),
					),
				),
		]
	},
	update: ($, message) => {
		const result = reduce($.props, $.model, message)
		return $.set(result.model).emit(
			...result.events,
			...showedView($.props, $.model, result.model, message),
		)
	},
})

/** Says what part of the canvas is in view, once a message changed it. */
const showedView = (
	props: CanvasViewportProps,
	before: CanvasViewportModel,
	after: CanvasViewportModel,
	message: CanvasViewportMessage,
): ReadonlyArray<ViewportEvent> => {
	const { camera, size } = after
	const same =
		before.size.w === size.w &&
		before.size.h === size.h &&
		before.camera.x === camera.x &&
		before.camera.y === camera.y &&
		before.camera.zoom === camera.zoom
	if (props.reportPointer !== true || size.w === 0 || same) {
		return []
	}
	const by =
		message._tag === "ChangedFollow"
			? "follow"
			: message._tag === "MeasuredViewport"
				? "size"
				: "person"
	return [CanvasViewportEvents.ShowedView({ view: visibleBounds(camera, size), by })]
}

/** The text bar shows over text being edited: on a design canvas unless turned off, on a board when asked for. */
export const showsTextBar = (
	props: CanvasViewportProps,
	shape: Shape | undefined,
): shape is Shape =>
	shape !== undefined &&
	shape.kind === "text" &&
	canEdit(props) &&
	(props.textBar ?? props.sketch === undefined)
