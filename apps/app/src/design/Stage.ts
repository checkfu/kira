import { DRAWN_STYLE } from "@kira/board/Alone"
import { drawingSrc } from "@kira/board/CanvasHtml"
import { drawnStyles } from "@kira/board/ColourText"
import { piecesOf, Run } from "@kira/board/Runs"
import type { Rich } from "@kira/board/Runs"
import { TEXT_MARKS } from "./TextMarks.ts"
import { runAttrs } from "./TextDom.ts"
import { hearTyping, leaveText } from "./TextTyping.ts"
import type { CanvasEdited } from "@kira/board/Designs"
import { Effect, Option, Queue, Schema, Stream } from "effect"
import { Mount, UiSchema } from "effect/ui"
import type { View } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { fontSources } from "@kira/board/FontFile"
import { guidesIn } from "@kira/board/LayerGuides"
import { stillOf } from "@kira/board/Shader"
import { CarryFonts } from "./Fonts.ts"
import { Shade } from "./Shades.ts"
import { unclamped } from "./Clamp.ts"
import { textKeyOf } from "./Keys.ts"
import { penMessages, PenTrack } from "./Pen.ts"
import type { PenShown } from "./Pen.ts"
import { panBy, wheelZoom, zoomAt } from "../ui/uicontext/components/canvas/Camera.ts"
import { touch } from "../ui/uicontext/components/Touch.ts"
import type { Camera } from "../ui/uicontext/components/canvas/Camera.ts"
import { pinchBetween } from "../ui/uicontext/components/canvas/Viewport.core.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { KINDS } from "@kira/board/Canvas"
import { color, font } from "../ui/uicontext/components/tokens.stylex.ts"
import { dragMount } from "../ui/uicontext/components/canvas/Drag.ts"
import type { DragPoint } from "../ui/uicontext/components/canvas/Drag.ts"
import { carriedTo } from "./Gaps.ts"
import { edgesSnapped, linesOf } from "./Snap.ts"
import {
	frameUnder,
	freedAt,
	Holding,
	holdingOf,
	Into,
	intoOf,
	isFreeform,
	Slot,
	slotIn,
	slotMark,
	Spot,
	spotOf,
} from "./Flow.ts"
import { encloses, holdsLayers, sweepable, sweepHome } from "./Sweep.ts"
import type { SweepHome } from "./Sweep.ts"
import { computedOf } from "./Computed.ts"
import { BotFace } from "../bots/Face.ts"
import { facing } from "./AtWork.ts"
import type { AtWork } from "./AtWork.ts"
import { heldKeys } from "./HeldKeys.ts"
import type { Shape } from "./Mode.ts"
import { aheadOn, keepAhead, NOTHING_AHEAD } from "./WordsAhead.ts"
import { WordsHeard } from "./CursorChat.ts"
import { distances } from "./Measure.ts"
import { boxAround, Edge, Found, pullsOf } from "./Resize.ts"
import { turnOf } from "./Turn.ts"
import { isHtml, lieOf } from "./LieOf.ts"
import { isMac } from "../ui/uicontext/components/Kbd.ts"
import { pointMessages, PointTrack } from "./PathEdit.ts"
import type { PointsShown } from "./PathEdit.ts"
import { heldPictures, pastedHtml, pastesPictures } from "./Pictures.ts"
import { doublePressed, layersAt, layersUnder, pickedOn, pressed } from "./Reach.ts"
import type { Measure } from "./Measure.ts"
import type { Guide } from "./Snap.ts"
import { guideLines } from "./Guides.ts"

// The canvas of a design file: its top frames side by side on a plane the camera moves over.
// A layer is drawn as the element it is, with the styles it holds, and laid out by the
// browser: what the canvas shows is the HTML and CSS itself, not a picture of it.

export type Layer = CanvasEdited["layers"][number]

/**
 * The canvas, for the page to give the caret back to: it hears its keys (Enter, Backspace, the
 * arrows) only while it has it, and a sheet over it that ends takes the caret with it.
 */
export const CanvasRef = Html.ref("DesignStage.Canvas", "div")

/** Where the camera starts: the first frame a little in from the corner. */
export const FIRST_VIEW: Camera = { x: -64, y: -56, zoom: 1 }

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
	 * a layer placed by its offsets (position: absolute) was carried: how far, in the stage's pixels,
	 * from where it was when pressed, in its frame's own pixels
	 */
	MovedLayer: {
		layer: Schema.String,
		phase: Schema.Literals(["start", "move", "end"]),
		dx: Schema.Finite,
		dy: Schema.Finite,
		from: Schema.Struct({ x: Schema.Finite, y: Schema.Finite }),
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
const StageMessage = UiSchema.TaggedEnum(stageMessages)

const SnapGuides = Schema.fromJsonString(
	Schema.Struct({ xs: Schema.Array(Schema.Finite), ys: Schema.Array(Schema.Finite) }),
)

/** The ruler guides the stage says it shows, in its pixels; none where it says nothing. */
const snapGuidesIn = (written: string | null) =>
	written === null
		? { xs: [], ys: [] }
		: Option.getOrElse(Schema.decodeUnknownOption(SnapGuides)(written), () => ({
				xs: [],
				ys: [],
			}))

/**
 * What a layer may snap to: its frame's edges and center, and those of the layers beside it,
 * all where they are drawn now, in the pixels of `stage`. A frame on the page snaps to nothing.
 */
const snapsIn = (stage: Element, layer: Element) => {
	const origin = stage.getBoundingClientRect()
	const boxOf = (element: Element) => {
		const rect = element.getBoundingClientRect()
		return {
			x: rect.left - origin.left,
			y: rect.top - origin.top,
			width: rect.width,
			height: rect.height,
		}
	}
	// the guides dragged out of the rulers, where they stand on the stage
	const ruled = snapGuidesIn(stage.getAttribute("data-snap-guides"))
	const frame = layer.parentElement?.closest("[data-layer]")
	if (frame === null || frame === undefined) {
		// a layer on the page meets only the guides: with none shown, it snaps to nothing
		return ruled.xs.length === 0 && ruled.ys.length === 0
			? null
			: {
					box: boxOf(layer),
					frame: { x: 0, y: 0, width: origin.width, height: origin.height },
					beside: [],
					xs: ruled.xs,
					ys: ruled.ys,
				}
	}
	const beside = [...frame.children].flatMap((each) =>
		each !== layer && each.hasAttribute("data-layer") ? [boxOf(each)] : [],
	)
	const lines = [boxOf(frame), ...beside].map(linesOf)
	// the frame's layout guides, if it has any shown: their lines are met as the layers' are
	const zoom = Number.parseFloat(stage.getAttribute("data-zoom") ?? "")
	const guides = guideLines(
		boxOf(frame),
		zoom > 0 ? zoom : 1,
		guidesIn(frame.getAttribute("data-guides")),
	)
	return {
		box: boxOf(layer),
		frame: boxOf(frame),
		beside,
		xs: [...lines.flatMap((each) => each.xs), ...guides.xs, ...ruled.xs],
		ys: [...lines.flatMap((each) => each.ys), ...guides.ys, ...ruled.ys],
	}
}

/** The sides first, then the corners over their ends. */
const EDGES = Edge.literals

/** Where a handle is pulled to, and the keys held. */
type Pulled = Pick<
	PointerEvent,
	"clientX" | "clientY" | "shiftKey" | "altKey" | "metaKey" | "ctrlKey"
>

/** The keys that change how a drag goes while it lasts. */
const MODIFIERS: ReadonlySet<string> = new Set(["Shift", "Alt", "Meta", "Control"])

/** The same place, with the keys held now. */
const withKeys = ({ clientX, clientY }: Pulled, keys: KeyboardEvent): Pulled => ({
	clientX,
	clientY,
	shiftKey: keys.shiftKey,
	altKey: keys.altKey,
	metaKey: keys.metaKey,
	ctrlKey: keys.ctrlKey,
})

/** The layers picked, as they are drawn: their sizes and turns, and their places where they have one. */
const foundIn = (stage: Element, ids: ReadonlyArray<string>): ReadonlyArray<Found> =>
	ids.flatMap((id) => {
		const element = stage.querySelector(`[data-kind][data-layer="${CSS.escape(id)}"]`)
		return element !== null && isHtml(element) && !element.hasAttribute("data-locked")
			? [
					{
						layer: id,
						width: element.offsetWidth,
						height: element.offsetHeight,
						turn: turnOf(getComputedStyle(element).rotate),
						place: onCanvasAt(element) ?? placedAt(element),
					},
				]
			: []
	})

/**
 * A handle of the selected layer dragged: how far, once a frame, with the edges it moves snapped
 * to its frame's and the layers' beside it when they come within reach, the guides drawn where
 * they met. What it snaps to is read where it is drawn as the drag starts. With shift, alt or ⌘, or
 * several layers sized together, it goes freely; a key pressed or let go meanwhile counts at once.
 */
const DragHandle = Mount.makeStream(
	"DesignStage.DragHandle",
	{ args: { edge: Edge } },
	(node: HTMLElement, { edge }) =>
		Stream.callback<StageMessage>((queue) =>
			Effect.acquireRelease(
				Effect.sync(() => {
					let start: {
						x: number
						y: number
						id: number
						snap: ReturnType<typeof snapsIn>
					} | null = null
					let last: Pulled | null = null
					/** where the pointer was last, for a modifier pressed with it held still */
					let at: Pulled | null = null
					let frame = 0
					let guided = false
					const moves = pullsOf(edge)
					const tell = (
						event: Pulled,
						phase: "start" | "move" | "end",
						found?: ReadonlyArray<Found>,
					) => {
						if (start === null) {
							return
						}
						const dx = event.clientX - start.x
						const dy = event.clientY - start.y
						const snap =
							start.snap === null ||
							event.altKey ||
							event.shiftKey ||
							event.metaKey ||
							event.ctrlKey ||
							phase === "start"
								? null
								: edgesSnapped(
										{
											x: start.snap.box.x + (moves.x === -1 ? dx : 0),
											y: start.snap.box.y + (moves.y === -1 ? dy : 0),
											width: start.snap.box.width + moves.x * dx,
											height: start.snap.box.height + moves.y * dy,
										},
										moves,
										start.snap,
										start.snap.frame,
									)
						const guides = phase === "end" || snap === null ? [] : snap.guides
						if (guides.length > 0 || guided) {
							guided = guides.length > 0
							Queue.offerUnsafe(queue, StageMessage.Guided({ lines: guides }))
						}
						Queue.offerUnsafe(
							queue,
							StageMessage.DraggedHandle({
								edge,
								phase,
								dx: dx + (snap?.dx ?? 0),
								dy: dy + (snap?.dy ?? 0),
								keep: event.shiftKey,
								centre: event.altKey,
								crop: event.metaKey || event.ctrlKey,
								...(found === undefined ? {} : { found }),
							}),
						)
					}
					const flush = () => {
						frame = 0
						if (last !== null) {
							tell(last, "move")
						}
						last = null
					}
					const down = (event: PointerEvent) => {
						if (event.button !== 0 || start !== null) {
							return
						}
						event.preventDefault()
						const stage = node.closest<HTMLElement>("[data-selected]")
						const also = (stage?.getAttribute("data-also") ?? "")
							.split(" ")
							.filter((each) => each !== "")
						const id = stage?.getAttribute("data-selected") ?? null
						const layer =
							stage === null || stage === undefined || id === null
								? null
								: stage.querySelector(`[data-kind][data-layer="${CSS.escape(id)}"]`)
						start = {
							x: event.clientX,
							y: event.clientY,
							id: event.pointerId,
							snap:
								stage === null || stage === undefined || layer === null || also.length > 0
									? null
									: snapsIn(stage, layer),
						}
						node.setPointerCapture(event.pointerId)
						tell(event, "start", stage === null || id === null ? [] : foundIn(stage, [id, ...also]))
					}
					const move = (event: PointerEvent) => {
						if (start === null || event.pointerId !== start.id) {
							return
						}
						pull(event)
					}
					const pull = (to: Pulled) => {
						last = to
						at = to
						if (frame === 0) {
							frame = requestAnimationFrame(flush)
						}
					}
					const modified = (event: KeyboardEvent) => {
						if (start !== null && at !== null && MODIFIERS.has(event.key)) {
							pull(withKeys(at, event))
						}
					}
					const up = (event: PointerEvent) => {
						if (start === null || event.pointerId !== start.id) {
							return
						}
						cancelAnimationFrame(frame)
						frame = 0
						last = null
						tell(event, "end")
						at = null
						start = null
					}
					// given up: nothing is said of where it was, so nothing is kept
					const giveUp = () => {
						cancelAnimationFrame(frame)
						frame = 0
						last = null
						at = null
						start = null
						if (guided) {
							guided = false
							Queue.offerUnsafe(queue, StageMessage.Guided({ lines: [] }))
						}
						Queue.offerUnsafe(queue, StageMessage.GaveUp())
					}
					const taken = (event: PointerEvent) => {
						if (start !== null && event.pointerId === start.id) {
							giveUp()
						}
					}
					const escaped = (event: KeyboardEvent) => {
						if (event.key === "Escape" && start !== null) {
							// this Escape ends the resize, and nothing else
							event.stopPropagation()
							giveUp()
						}
					}
					node.addEventListener("pointerdown", down)
					node.addEventListener("pointermove", move)
					node.addEventListener("pointerup", up)
					node.addEventListener("pointercancel", taken)
					window.addEventListener("keydown", escaped, true)
					window.addEventListener("keydown", modified)
					window.addEventListener("keyup", modified)
					return () => {
						cancelAnimationFrame(frame)
						node.removeEventListener("pointerdown", down)
						node.removeEventListener("pointermove", move)
						node.removeEventListener("pointerup", up)
						node.removeEventListener("pointercancel", taken)
						window.removeEventListener("keydown", escaped, true)
						window.removeEventListener("keydown", modified)
						window.removeEventListener("keyup", modified)
					}
				}),
				(stop) => Effect.sync(stop),
			).pipe(Effect.andThen(Effect.never)),
		),
)

const DragTurn = dragMount(
	"DesignStage.DragTurn",
	(point: DragPoint): StageMessage =>
		StageMessage.Turned({ phase: point.phase, dx: point.dx, dy: point.dy, shift: point.shift }),
	// a turn given up keeps nothing, as a carry and a resize
	{ givenUp: () => StageMessage.GaveUp() },
)
type StageMessage = typeof StageMessage.Type

/** The camera after the wheel moved: a pan, or a zoom about the pointer. */
/** The camera after two fingers pinched: zoomed about their middle, and moved as it moved. */
export const pinched = (
	camera: Camera,
	pinch: {
		readonly x: number
		readonly y: number
		readonly scale: number
		readonly dx: number
		readonly dy: number
	},
): Camera => panBy(zoomAt(camera, pinch, camera.zoom * pinch.scale), pinch.dx, pinch.dy)

export const scrolled = (
	camera: Camera,
	wheel: {
		readonly x: number
		readonly y: number
		readonly dx: number
		readonly dy: number
		readonly zoom: boolean
	},
): Camera => (wheel.zoom ? wheelZoom(camera, wheel, wheel.dy) : panBy(camera, -wheel.dx, -wheel.dy))

/**
 * Follows presses and the wheel on the stage. Wheel moves are added up and sent once a frame,
 * so the page changes at most once a frame however fast they arrive.
 */
/** How far a pressed layer is carried before it is a drag and not a click. */
const DRAG_START = 6

/** The least time between two reports of where the pointer is: under what the workspace passes on. */
const POINT_GAP = 60

/** A long press, which the browser says as a right click with no right button. */
const touched = (event: MouseEvent) =>
	"pointerType" in event && (event.pointerType === "touch" || event.pointerType === "pen")

const isElement = (target: EventTarget | null): target is Element =>
	target !== null && "closest" in target

/**
 * Where a layer placed by its offsets sits in its frame, as its left and top would say it; null
 * for a layer in the frame's flow.
 */
/**
 * Where a frame that sits on the canvas itself is, in the canvas's own pixels: its frame or its
 * label was pressed. Null for a layer inside a frame.
 *
 * SEEN by a new person: a frame on the canvas was picked by a drag and did not move, and the
 * only word was that its frame stacks its layers. Frames sit on the canvas freely
 */
const onCanvasAt = (layer: Element | null | undefined): { x: number; y: number } | null => {
	const board = layer?.parentElement
	return board !== null &&
		board !== undefined &&
		isHtml(board) &&
		board.parentElement?.hasAttribute("data-plane") === true
		? { x: board.offsetLeft, y: board.offsetTop }
		: null
}

/** Where a frame on the page is on the canvas, and how large it is. */
const spotOnPage = (frame: HTMLElement): Spot | null => {
	const at = onCanvasAt(frame)
	return at === null
		? null
		: {
				layer: frame.getAttribute("data-layer") ?? "",
				left: at.x,
				top: at.y,
				width: frame.offsetWidth,
				height: frame.offsetHeight,
				wide: false,
				tall: false,
				slot: null,
			}
}

/** The middle of the box dragged from a point to the pointer. */
const middleOf = (event: PointerEvent, from: { readonly x: number; readonly y: number }) => ({
	x: (from.x + event.clientX) / 2,
	y: (from.y + event.clientY) / 2,
})

/** Where a layer and each layer holding it start on the stage: the corner inside its border. */
const homesOf = (
	layer: Element | null | undefined,
	stage: DOMRect,
	at: { readonly x: number; readonly y: number },
): ReadonlyArray<{ layer: string; x: number; y: number; slot: Slot | null }> => {
	if (layer === null || layer === undefined) {
		return []
	}
	const rect = layer.getBoundingClientRect()
	return [
		{
			layer: layer.getAttribute("data-layer") ?? "",
			x: Math.round(rect.left - stage.left),
			y: Math.round(rect.top - stage.top),
			slot: slotIn(layer, at),
		},
		...homesOf(layer.parentElement?.closest("[data-kind][data-layer]"), stage, at),
	]
}

const placedAt = (layer: Element | null | undefined): { x: number; y: number } | null => {
	if (layer === null || layer === undefined) {
		return null
	}
	// a placed layer's left and top read as the pixels it is at, even while they are auto
	const style = getComputedStyle(layer)
	return style.position === "absolute"
		? { x: Number.parseFloat(style.left) || 0, y: Number.parseFloat(style.top) || 0 }
		: null
}

type Rect = {
	readonly x: number
	readonly y: number
	readonly width: number
	readonly height: number
}

/**
 * The frame in view: of the top frames that show in `view` at all, the one whose middle is
 * nearest the view's middle. None when no frame shows. A paste with nothing selected goes there.
 */
export const frameInView = (
	view: Rect,
	frames: ReadonlyArray<{ readonly id: string; readonly box: Rect }>,
): string | null => {
	const middle = (box: Rect) => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 })
	const centre = middle(view)
	const far = (box: Rect) => Math.hypot(middle(box).x - centre.x, middle(box).y - centre.y)
	const shown = frames.filter(
		({ box }) =>
			box.x < view.x + view.width &&
			box.x + box.width > view.x &&
			box.y < view.y + view.height &&
			box.y + box.height > view.y,
	)
	const [first] = shown.toSorted((one, other) => far(one.box) - far(other.box))
	return first?.id ?? null
}

/**
 * What a press on the empty canvas starts. A mouse or a pen sweeps a box to pick frames; a
 * finger has no wheel and no Space key, so it moves the canvas.
 */
export const onNothing = (pointer: string): "pan" | "sweep" =>
	pointer === "touch" ? "pan" : "sweep"

/**
 * Where a box the browser scrolled belongs: one that hides what runs over its edge is never
 * scrolled, the way it hides it. The browser does scroll it, to show the caret of a text that has
 * run over the edge. SEEN: the page stood 428 pixels to the left in its own frame, and stayed so.
 */
export const unscrolled = (
	hides: { readonly overflowX: string; readonly overflowY: string },
	at: { readonly left: number; readonly top: number },
) => ({
	left: hides.overflowX === "hidden" ? 0 : at.left,
	top: hides.overflowY === "hidden" ? 0 : at.top,
})

const onScrolled = ({ target }: Event) => {
	if (isElement(target)) {
		const at = { left: target.scrollLeft, top: target.scrollTop }
		const to = unscrolled(getComputedStyle(target), at)
		if (to.left !== at.left || to.top !== at.top) {
			target.scrollTo(to)
		}
	}
}

/** The browser's own pinch would zoom the whole page. */
const onGesture = (event: Event) => event.preventDefault()

/** Where on the canvas a frame was put, as its left and top say: nothing for one never moved. */
const onCanvas = (styles: Readonly<Record<string, string>>): Record<string, string> => {
	const { left, top } = styles
	return left === undefined || top === undefined || left === "" || top === ""
		? {}
		: { position: "absolute", left, top }
}

/** A frame on the canvas as it is drawn on its board: without the left and top the board took. */
const unplaced = <L extends { readonly styles: Readonly<Record<string, string>> }>(layer: L): L => {
	const { left: _left, top: _top, ...styles } = layer.styles
	return { ...layer, styles }
}

// Files carried over the canvas may be let go on it; without this the browser would leave the
// design to show the file
const onFilesOver = (event: DragEvent) => {
	if (event.dataTransfer?.types.includes("Files") === true) {
		event.preventDefault()
		event.dataTransfer.dropEffect = "copy"
	}
}

/** The stage's own gestures and readings: what it says as it is used and drawn. */
export const Track = Mount.makeStream("DesignStage.Track", {}, (node: HTMLElement) =>
	Stream.callback<StageMessage>((queue) => {
		const offer = (message: StageMessage) => Queue.offerUnsafe(queue, message)
		// words typed for a text before it opens: from the click that puts it down, or opens it
		const ahead = keepAhead(node, (key) => offer(StageMessage.HeldKey({ key })))
		/** Whether a press goes straight to the deepest layer: with ⌘, or always for who wants that. */
		// On a Mac, Ctrl with a press is a right click
		const mac = isMac()
		const deepKey = (event: { readonly metaKey: boolean; readonly ctrlKey: boolean }) =>
			event.metaKey || (event.ctrlKey && !mac)
		const deeply = (event: { readonly metaKey: boolean; readonly ctrlKey: boolean }) =>
			deepKey(event) || node.hasAttribute("data-deep")
		// a pointer press carries no count of presses: the double click does
		const onDouble = (event: MouseEvent) => {
			// with the hand or the comment tool, two quick clicks are two, and open nothing
			if (node.hasAttribute("data-panning") || node.hasAttribute("data-commenting")) {
				return
			}
			// what is drawn at that point, through the picked layer's resize handles: they cover a few
			// pixels of its edge, and a double-click on the last letter of a text opened nothing there
			// (SEEN, KIR-246). A layer drawn over it still hides it.
			const under =
				document
					.elementsFromPoint(event.clientX, event.clientY)
					.find((each) => each.closest("[data-handle]") === null) ?? null
			// a handle: its axis fits, or fills. Not over the words of the text picked, whose side it
			// covers a little of: there they open
			const handle = isElement(event.target) ? event.target.closest("[data-handle]") : null
			const edge = EDGES.find((each) => each === handle?.getAttribute("data-handle"))
			const own = under?.closest('[data-kind="text"]')?.getAttribute("data-layer") ?? null
			if (edge !== undefined && (own === null || own !== node.getAttribute("data-selected"))) {
				offer(StageMessage.FittedHandle({ edge, fill: event.altKey }))
				return
			}
			const reached = doublePressed(
				layersUnder(under),
				node.getAttribute("data-selected"),
				event.shiftKey || deepKey(event),
			)
			// a level in, until it is on the layer itself: then it is opened
			if (reached !== null && !reached.opens) {
				offer(StageMessage.PressedLayer({ layer: reached.layer, shift: false }))
				return
			}
			const text = under?.closest('[data-plane] [data-kind="text"]')
			const id = text?.getAttribute("data-layer")
			if (id !== null && id !== undefined) {
				// an archived design opens none, and one that is open has its keys already
				if (!node.hasAttribute("data-archived") && text?.hasAttribute("contenteditable") !== true) {
					ahead.asked(id)
				}
				offer(StageMessage.OpenedText({ layer: id, at: { x: event.clientX, y: event.clientY } }))
			}
			const drawing = under?.closest('[data-plane] [data-kind="vector"]:not([data-locked])')
			const drawn = drawing?.getAttribute("data-layer")
			if (drawn !== null && drawn !== undefined) {
				offer(StageMessage.OpenedPath({ layer: drawn }))
			}
		}
		// A right click opens the menu for the layer there, picked first unless it is among those
		// picked; with ⌘ it lists every layer there instead. In words being typed it is the browser's:
		// it stops here, before the area around the stage that opens the menu
		const onContext = (event: MouseEvent) => {
			const target = isElement(event.target) ? event.target : null
			if (target !== null && target.closest("[contenteditable]") !== null) {
				event.stopPropagation()
				return
			}
			// asked for by the Menu key, it is for what is picked, not for what the pointer is over
			if (event.button !== 2 && !event.ctrlKey && !touched(event)) {
				return
			}
			if (deepKey(event)) {
				offer(StageMessage.Listed({ layers: layersAt(event.clientX, event.clientY) }))
				return
			}
			// the bars over the stage are not the canvas
			if (target !== node && (target?.closest("[data-plane], [data-handle]") ?? null) === null) {
				return
			}
			const under = document
				.elementsFromPoint(event.clientX, event.clientY)
				.find((each) => each.closest("[data-handle]") === null)
			offer(
				StageMessage.AskedMenu({
					layer: pressed(
						layersUnder(under ?? null),
						pickedOn(node),
						node.hasAttribute("data-deep"),
					),
				}),
			)
		}
		const onPaste = (event: ClipboardEvent) => {
			const target = event.target
			const held = event.clipboardData
			if (held === null || (isElement(target) && target.closest("[contenteditable]") !== null)) {
				return
			}
			const plain = held.getData("text/plain")
			const rich = held.getData("text/html")
			const pictures = pastesPictures({ plain, rich }) ? heldPictures(held.files) : []
			if (pictures.length > 0) {
				event.preventDefault()
				offer(StageMessage.PastedPictures({ pictures }))
				return
			}
			const html = pastedHtml({ plain, rich })
			if (html !== "") {
				event.preventDefault()
				const stage = node.getBoundingClientRect()
				const near = frameInView(
					stage,
					[
						...node.querySelectorAll<HTMLElement>(
							'[data-plane] [data-kind="frame"][data-layer]:not([data-locked])',
						),
					]
						// the outermost frames: one drawn in another is not where a page's words go
						.filter((frame) => frame.parentElement?.closest("[data-layer]") === null)
						.flatMap((frame) => {
							const id = frame.getAttribute("data-layer")
							return id === null ? [] : [{ id, box: frame.getBoundingClientRect() }]
						}),
				)
				offer(StageMessage.Pasted({ html, near }))
			}
		}
		const onFilesDropped = (event: DragEvent) => {
			const carried = event.dataTransfer
			if (carried === null || !carried.types.includes("Files")) {
				return
			}
			event.preventDefault()
			const stage = node.getBoundingClientRect()
			const frame = document
				.elementFromPoint(event.clientX, event.clientY)
				?.closest('[data-plane] [data-kind="frame"][data-layer]:not([data-locked])')
			const id = frame?.getAttribute("data-layer") ?? null
			const box = frame?.getBoundingClientRect()
			offer(
				StageMessage.DroppedPictures({
					pictures: heldPictures(carried.files),
					x: Math.round(event.clientX - stage.left),
					y: Math.round(event.clientY - stage.top),
					frame:
						id === null || box === undefined
							? null
							: {
									id,
									x: Math.round(box.left - stage.left),
									y: Math.round(box.top - stage.top),
									width: Math.round(box.width),
								},
				}),
			)
		}
		// A copy or a cut of the layers picked puts their HTML on the clipboard as text: what a
		// paste here, or in any editor, takes. Words selected while typing are left to the browser.
		const onCopy = (event: ClipboardEvent) => {
			const target = event.target
			const html = node.getAttribute("data-html")
			if (
				event.clipboardData === null ||
				html === null ||
				html === "" ||
				(isElement(target) && target.closest("[contenteditable]") !== null)
			) {
				return
			}
			event.preventDefault()
			event.clipboardData.setData("text/plain", html)
			if (event.type === "cut") {
				offer(StageMessage.CutLayer())
			}
		}
		// the browser's own meaning of the key (a bookmark) is not wanted on the canvas
		const onKey = (event: KeyboardEvent) => {
			const mod = event.metaKey || event.ctrlKey
			const typing = isElement(event.target) && event.target.closest("[contenteditable]") !== null
			if ((event.key === "Enter" || event.key === "Tab") && event.target === node) {
				// on a button over the canvas they are the button's; here they go through the layers,
				// and with none picked Tab leaves the canvas as it leaves any control
				if (event.key === "Enter" || node.hasAttribute("data-selected")) {
					event.preventDefault()
					offer(
						StageMessage.PressedStageKey({
							key: event.key,
							code: event.code,
							mod,
							shift: event.shiftKey,
							alt: event.altKey,
						}),
					)
				}
			} else if (mod && event.key.toLowerCase() === "d") {
				event.preventDefault()
				offer(StageMessage.PressedDuplicate())
			} else if (
				// mod+A picks the layers (PressedStageKey), not every word on the page; in words being
				// typed it is the browser's own
				(mod && event.code === "KeyA" && !event.altKey && !typing) ||
				((event.key === "PageDown" || event.key === "PageUp") && !typing) ||
				// mod+R names the selected layer; with none it is the browser's, which loads the page again
				(mod &&
					event.code === "KeyR" &&
					!event.altKey &&
					!event.shiftKey &&
					!typing &&
					node.hasAttribute("data-selected")) ||
				// a tool is put down here: the page's own Escape, for a focus elsewhere, has nothing to do
				(event.key === "Escape" &&
					(node.hasAttribute("data-armed") ||
						node.hasAttribute("data-panning") ||
						node.hasAttribute("data-commenting"))) ||
				// an arrow moves the selected layer, or the view with none; never the page around it
				(event.key.startsWith("Arrow") && !typing) ||
				// the browser's own for these is back and forward, its plain paste, and loading again
				(mod && !event.altKey && !typing && (event.key === "[" || event.key === "]")) ||
				(mod &&
					event.shiftKey &&
					!event.altKey &&
					!typing &&
					(event.code === "KeyV" ||
						(event.code === "KeyR" && node.hasAttribute("data-selected")))) ||
				(mod && ["=", "+", "-", "0"].includes(event.key)) ||
				(event.shiftKey && (event.code === "Digit1" || event.code === "Digit2")) ||
				// the browser's own for some of these is its source or its console; in words being typed
				// alt with a mark is a letter
				(!typing &&
					textKeyOf({
						key: event.key,
						code: event.code,
						mod,
						shift: event.shiftKey,
						alt: event.altKey,
					}) !== undefined)
			) {
				// the browser's own zoom would scale the whole page, not the canvas: the key
				// itself is said by the stage's keydown (PressedStageKey)
				event.preventDefault()
			}
		}
		return Effect.acquireRelease(
			Effect.sync(() => {
				const wheel = { x: 0, y: 0, dx: 0, dy: 0, zoom: false }
				let frame = 0
				const flush = () => {
					frame = 0
					if (wheel.dx !== 0 || wheel.dy !== 0) {
						offer(StageMessage.ScrolledWheel({ ...wheel }))
						wheel.dx = 0
						wheel.dy = 0
					}
				}
				const onWheel = (event: WheelEvent) => {
					event.preventDefault()
					const lines = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? node.clientHeight : 1
					const zoom = event.ctrlKey || event.metaKey
					// a burst that switches between zoom and pan starts a new message
					if (zoom !== wheel.zoom) {
						flush()
					}
					const rect = node.getBoundingClientRect()
					wheel.zoom = zoom
					wheel.x = event.clientX - rect.left
					wheel.y = event.clientY - rect.top
					wheel.dx += event.deltaX * lines
					wheel.dy += event.deltaY * lines
					if (frame === 0) {
						frame = requestAnimationFrame(flush)
					}
				}
				// Held space, the hand or the middle button carries the view instead of a layer.
				const held = heldKeys(node)
				/** where the comment tool was pressed, until the press is over */
				let commented: { x: number; y: number; layer: string | null } | null = null
				let panning: { x: number; y: number } | null = null
				// Two fingers on a touch screen pinch and move the canvas. Each finger's place is kept
				// from its press; the second one down gives up whatever the first had begun.
				const fingers = new Map<number, { x: number; y: number }>()
				const placeOf = (event: PointerEvent) => {
					const rect = node.getBoundingClientRect()
					return { x: event.clientX - rect.left, y: event.clientY - rect.top }
				}
				const pair = (): readonly [{ x: number; y: number }, { x: number; y: number }] | null => {
					const [first, second] = [...fingers.values()]
					return first === undefined || second === undefined ? null : [first, second]
				}
				const onLift = (event: PointerEvent) => {
					fingers.delete(event.pointerId)
				}
				const onDown = (event: PointerEvent) => {
					if (event.pointerType === "touch") {
						fingers.set(event.pointerId, placeOf(event))
						if (fingers.size >= 2) {
							event.preventDefault()
							if (fingers.size === 2) {
								onTaken()
							}
							return
						}
					}
					if (event.button === 0 && held.now() === "zoom") {
						event.preventDefault()
						offer(StageMessage.ZoomedAt({ ...placeOf(event), out: event.altKey }))
						return
					}
					if (
						event.button === 1 ||
						(event.button === 0 && (held.now() === "carry" || node.hasAttribute("data-panning")))
					) {
						event.preventDefault()
						panning = { x: event.clientX, y: event.clientY }
						node.style.cursor = "grabbing"
						return
					}
					if (event.button !== 0 || (mac && event.ctrlKey)) {
						return
					}
					const under = document.elementFromPoint(event.clientX, event.clientY)
					// what floats over the canvas (the zoom buttons, a notice) is not the canvas
					if (
						under === null ||
						under.closest("[data-handle]") !== null ||
						!(under === node || under.closest("[data-plane]") !== null)
					) {
						return
					}
					// a locked layer is not picked here: what holds it is, or nothing
					const reached = layersUnder(under)
					const id = pressed(reached, pickedOn(node), deeply(event))
					const layer = reached.find((each) => each.layer === id)?.element ?? null
					// with the comment tool a press says where, and what is deepest there; it picks nothing
					if (node.hasAttribute("data-commenting")) {
						commented = { ...placeOf(event), layer: reached.at(-1)?.layer ?? null }
						return
					}
					// with a shape's tool in hand every press starts its box, on a layer or on nothing
					if (node.hasAttribute("data-armed")) {
						sweep = { x: event.clientX, y: event.clientY, far: false, home: { frame: null } }
						return
					}
					const start = { x: event.clientX, y: event.clientY, far: false }
					const typed = under.closest("[contenteditable]") !== null
					// a drag from a frame's empty part, or with ⌘ from anywhere, draws a box in it: what is
					// pressed is picked when let go in place, so a box leaves what was picked alone till then
					const home =
						id === null || typed || onNothing(event.pointerType) === "pan"
							? null
							: sweepHome(
									reached.map(({ layer: each, top, element }) => ({
										layer: each,
										top,
										holds: holdsLayers(element),
									})),
									{ always: deepKey(event), adds: event.shiftKey, picked: pickedOn(node).layers },
								)
					if (home !== null) {
						sweep = { ...start, home, tap: { layer: id } }
						return
					}
					// with shift a box on the page adds to what is picked, so that stays until it is let go
					if (id === null && event.shiftKey && onNothing(event.pointerType) === "sweep") {
						sweep = { ...start, home: { frame: null }, tap: { layer: null } }
						return
					}
					offer(StageMessage.PressedLayer({ layer: id, shift: event.shiftKey }))
					// a press on nothing may become a box drawn around frames, to pick them all; a
					// finger's moves the canvas instead, as a finger does everywhere else
					if (id === null && onNothing(event.pointerType) === "pan") {
						panning = { x: event.clientX, y: event.clientY }
						return
					}
					sweep = id === null ? { ...start, home: { frame: null } } : null
					// a press on a layer may become a drag of it; words being typed are not dragged
					if (id !== null && !event.shiftKey && !typed) {
						press = {
							layer: id,
							x: event.clientX,
							y: event.clientY,
							far: false,
							// a frame on the canvas itself is carried too: the canvas stacks nothing
							// (asked first: a frame's label is itself placed by offsets, over its frame)
							from: onCanvasAt(layer) ?? placedAt(layer),
							// (a frame on the canvas meets only the guides dragged out of the rulers)
							snap:
								layer === null || (onCanvasAt(layer) === null && placedAt(layer) === null)
									? null
									: snapsOf(layer),
							over: frameUnder(event, layer),
						}
					}
				}
				// A drag of a layer: once the pointer has gone DRAG_START from the press, the place
				// under it is marked, and letting go there moves the layer. Over the middle of a
				// frame it goes inside; over the start or end of any layer, before or after it,
				// along the way its frame lays things out.
				// a layer placed by its offsets is carried to a new place, not moved among the others
				let press: {
					layer: string
					x: number
					y: number
					far: boolean
					from: { x: number; y: number } | null
					snap: ReturnType<typeof snapsOf>
					/** the frame under it as it was pressed */
					over: HTMLElement | null
				} | null = null
				const snapsOf = (layer: Element) => snapsIn(node, layer)
				let guided = "[]"
				const guide = (lines: ReadonlyArray<Guide>) => {
					const said = JSON.stringify(lines)
					if (said !== guided) {
						guided = said
						offer(StageMessage.Guided({ lines }))
					}
				}
				// the gaps as wide as one beside the layer carried, shown as distances are
				let spacing = "[]"
				const spaced = (lines: ReadonlyArray<Measure>) => {
					const said = JSON.stringify(lines)
					if (said !== spacing) {
						spacing = said
						offer(StageMessage.Measuring({ lines }))
					}
				}
				const moved = (
					event: Pulled,
					phase: "start" | "move" | "end",
					held: NonNullable<typeof press>,
				) => {
					if (held.from === null) {
						return
					}
					const dx = event.clientX - held.x
					const dy = event.clientY - held.y
					carried = event
					// ⌘ carries it freely, without snapping; alt carries a copy of it
					const snap =
						held.snap === null || event.metaKey || event.ctrlKey
							? null
							: carriedTo(
									{ ...held.snap.box, x: held.snap.box.x + dx, y: held.snap.box.y + dy },
									held.snap,
									Number(node.getAttribute("data-zoom") ?? "1") || 1,
								)
					guide(phase === "end" || snap === null ? [] : snap.guides)
					spaced(phase === "end" || snap === null ? [] : snap.gaps)
					const into = event.altKey ? null : entered(event, held)
					showMark(phase === "end" ? null : (into?.mark ?? null))
					offer(
						StageMessage.MovedLayer({
							layer: held.layer,
							phase,
							dx: dx + (snap?.dx ?? 0),
							dy: dy + (snap?.dy ?? 0),
							from: held.from,
							copy: event.altKey,
							into: into?.into ?? null,
						}),
					)
				}
				const drawnAs = (layer: string) => {
					const found = node.querySelector(
						`[data-plane] [data-kind][data-layer="${CSS.escape(layer)}"]`,
					)
					return found !== null && isHtml(found) ? found : null
				}
				// The other frame a layer is carried over, and the mark of where it goes in it. The frame
				// that was under it when it was pressed is not another: a badge over a card, moved a
				// little, stays over it
				const entered = (event: Pulled, held: NonNullable<typeof press>) => {
					const layer = drawnAs(held.layer)
					const home = layer?.parentElement?.closest<HTMLElement>("[data-kind][data-layer]") ?? null
					const frame = home === null ? null : frameUnder(event, layer)
					if (home === null || frame === null || frame === home || frame === held.over) {
						return null
					}
					const slot = deepKey(event) ? null : slotIn(frame, { x: event.clientX, y: event.clientY })
					return { into: intoOf(home, frame, slot), mark: markOf(frame, slot) }
				}
				const markOf = (frame: Element, slot: Slot | null) =>
					slotMark(frame, slot ?? { beside: null, where: "after" }, node.getBoundingClientRect())
				// The frame a layer in a flow is put in at an absolute position, let go here
				const freeing = (event: Pulled, held: NonNullable<typeof press>) => {
					if (event.altKey) {
						return null
					}
					const layer = drawnAs(held.layer)
					const frame = frameUnder(event, layer)
					return layer === null ||
						frame === null ||
						layer.parentElement?.closest("[data-layer]") === null ||
						!(deepKey(event) || isFreeform(frame))
						? null
						: { layer, frame }
				}
				/** where a layer is carried to now, for a key pressed or let go with the pointer still */
				let carried: Pulled | null = null
				const onHeldKey = (event: KeyboardEvent) => {
					if (press?.far === true && carried !== null && MODIFIERS.has(event.key)) {
						moved(withKeys(carried, event), "move", press)
					}
				}
				let marked = "null"
				const showMark = (box: Box | null) => {
					const said = JSON.stringify(box)
					if (said !== marked) {
						marked = said
						offer(StageMessage.DraggedOver({ mark: box }))
					}
				}
				let sweep: {
					x: number
					y: number
					far: boolean
					home: SweepHome
					/** what was pressed, picked if the pointer is let go in place; none when it already is */
					tap?: { readonly layer: string | null }
				} | null = null
				const swept = (
					event: PointerEvent,
					held: { readonly x: number; readonly y: number; readonly home: SweepHome },
				) => {
					const stage = node.getBoundingClientRect()
					const left = Math.min(held.x, event.clientX)
					const top = Math.min(held.y, event.clientY)
					const right = Math.max(held.x, event.clientX)
					const bottom = Math.max(held.y, event.clientY)
					const layers = sweepable(node, held.home).flatMap((each) =>
						encloses({ left, top, right, bottom }, each.getBoundingClientRect())
							? (each.getAttribute("data-layer") ?? [])
							: [],
					)
					return {
						box: {
							x: Math.round(left - stage.left),
							y: Math.round(top - stage.top),
							width: Math.round(right - left),
							height: Math.round(bottom - top),
						},
						layers,
					}
				}
				const aim = (event: PointerEvent, carried: string) => {
					const hit = document
						.elementFromPoint(event.clientX, event.clientY)
						?.closest("[data-plane] [data-kind][data-layer]:not([data-locked])")
					const over = hit?.getAttribute("data-layer")
					if (hit === null || hit === undefined || over === null || over === undefined) {
						return null
					}
					const rect = hit.getBoundingClientRect()
					const holder = hit.parentElement
					const flow = holder === null ? "" : getComputedStyle(holder)
					const across =
						flow !== "" && flow.display.includes("flex") && flow.flexDirection.startsWith("row")
					const part = across
						? (event.clientX - rect.left) / Math.max(1, rect.width)
						: (event.clientY - rect.top) / Math.max(1, rect.height)
					const frame = hit.getAttribute("data-kind") === "frame"
					const where = aimedWhere({
						frame,
						part,
						holds: hit.querySelector(`[data-layer="${CSS.escape(carried)}"]`) !== null,
					})
					const stage = node.getBoundingClientRect()
					const x = Math.round(rect.left - stage.left)
					const y = Math.round(rect.top - stage.top)
					const mark =
						where === "inside"
							? { x, y, width: Math.round(rect.width), height: Math.round(rect.height) }
							: across
								? {
										x: where === "before" ? x - 1 : x + Math.round(rect.width) - 1,
										y,
										width: 2,
										height: Math.round(rect.height),
									}
								: {
										x,
										y: where === "before" ? y - 1 : y + Math.round(rect.height) - 1,
										width: Math.round(rect.width),
										height: 2,
									}
					return { over, where, mark }
				}
				const onDrag = (event: PointerEvent) => {
					if (fingers.size >= 2) {
						const was = pair()
						if (fingers.has(event.pointerId)) {
							fingers.set(event.pointerId, placeOf(event))
						}
						const now = pair()
						if (was !== null && now !== null) {
							offer(StageMessage.Pinched(pinchBetween(was, now)))
						}
						return
					}
					if (panning !== null) {
						// carried as the wheel would scroll it, folded into one move a frame
						wheel.zoom = false
						wheel.dx -= event.clientX - panning.x
						wheel.dy -= event.clientY - panning.y
						panning = { x: event.clientX, y: event.clientY }
						if (frame === 0) {
							frame = requestAnimationFrame(flush)
						}
						return
					}
					if (sweep !== null) {
						if (
							!sweep.far &&
							Math.hypot(event.clientX - sweep.x, event.clientY - sweep.y) < DRAG_START
						) {
							return
						}
						sweep.far = true
						offer(StageMessage.Marquee({ box: swept(event, sweep).box }))
						// a shape dragged out in a frame that lays its layers out: where it will go
						if (node.hasAttribute("data-armed")) {
							const frame =
								document
									.elementFromPoint(sweep.x, sweep.y)
									?.closest('[data-plane] [data-kind="frame"][data-layer]:not([data-locked])') ??
								null
							const slot = frame === null ? null : slotIn(frame, middleOf(event, sweep))
							showMark(
								frame === null || slot === null
									? null
									: slotMark(frame, slot, node.getBoundingClientRect()),
							)
						}
						return
					}
					if (press === null) {
						return
					}
					if (
						!press.far &&
						Math.hypot(event.clientX - press.x, event.clientY - press.y) < DRAG_START
					) {
						return
					}
					const starting = !press.far
					press.far = true
					if (press.from !== null) {
						moved(event, starting ? "start" : "move", press)
						return
					}
					const free = freeing(event, press)
					if (free !== null) {
						showMark(markOf(free.frame, null))
						return
					}
					const aimed = aim(event, press.layer)
					const over = aimed === null || aimed.over === press.layer ? null : aimed.mark
					showMark(over)
				}
				const onUp = (event: PointerEvent) => {
					// said once the press is over: the press itself takes the caret to the canvas, and the
					// box that opens for the comment needs it
					if (commented !== null) {
						offer(StageMessage.CommentedAt(commented))
						commented = null
						return
					}
					if (panning !== null) {
						panning = null
						held.shown()
						return
					}
					const sweeping = sweep
					sweep = null
					if (sweeping !== null && node.hasAttribute("data-armed")) {
						if (node.getAttribute("data-armed") === "text") {
							ahead.putDown()
						}
						const stage = node.getBoundingClientRect()
						showMark(null)
						if (sweeping.far) {
							offer(StageMessage.Marquee({ box: null }))
						}
						offer(
							StageMessage.Drew({
								box: sweeping.far
									? swept(event, sweeping).box
									: {
											x: Math.round(sweeping.x - stage.left),
											y: Math.round(sweeping.y - stage.top),
											width: 0,
											height: 0,
										},
								over:
									document
										.elementFromPoint(sweeping.x, sweeping.y)
										?.closest("[data-plane] [data-layer]:not([data-locked])")
										?.getAttribute("data-layer") ?? null,
								homes: homesOf(
									document
										.elementFromPoint(sweeping.x, sweeping.y)
										?.closest("[data-plane] [data-kind][data-layer]:not([data-locked])"),
									stage,
									sweeping.far ? middleOf(event, sweeping) : sweeping,
								),
							}),
						)
						return
					}
					if (sweeping?.far === true) {
						offer(StageMessage.Marquee({ box: null }))
						offer(
							StageMessage.Marqueed({
								layers: [...swept(event, sweeping).layers],
								adds: event.shiftKey,
							}),
						)
						return
					}
					if (sweeping?.tap !== undefined) {
						const { layer } = sweeping.tap
						offer(StageMessage.PressedLayer({ layer, shift: event.shiftKey }))
						if (layer !== null && !event.shiftKey) {
							offer(StageMessage.TappedLayer({ layer }))
						}
						return
					}
					const was = press
					press = null
					carried = null
					if (was !== null && !was.far) {
						// pressed and let go in place: that layer alone, if it was one of several
						offer(StageMessage.TappedLayer({ layer: was.layer }))
						return
					}
					if (was === null) {
						return
					}
					if (was.from !== null) {
						moved(event, "end", was)
						carried = null
						return
					}
					showMark(null)
					const free = freeing(event, was)
					const spot =
						free === null
							? null
							: freedAt(free.layer, free.frame, {
									x: event.clientX - was.x,
									y: event.clientY - was.y,
								})
					if (free !== null && spot !== null) {
						offer(StageMessage.Freed({ frame: free.frame.getAttribute("data-layer") ?? "", spot }))
						return
					}
					const aimed = aim(event, was.layer)
					const copy = event.altKey
					if (!copy) {
						offer(
							StageMessage.LetGo({
								layer: was.layer,
								over: aimed?.over ?? null,
								where: aimed?.where ?? "inside",
							}),
						)
					}
					// let go over itself, a layer stays and a copy of it goes after it
					if (aimed !== null && (copy || aimed.over !== was.layer)) {
						offer(
							StageMessage.DroppedLayer({
								layer: was.layer,
								over: aimed.over,
								where: aimed.where,
								copy,
							}),
						)
					}
				}
				// A carry given up: Escape, or the browser took the pointer. Nothing is dropped and
				// nothing is said of where it was let go, so nothing is kept.
				const onTaken = () => {
					commented = null
					if (panning !== null) {
						panning = null
						held.shown()
						return
					}
					if (sweep?.far === true) {
						showMark(null)
						offer(StageMessage.Marquee({ box: null }))
					}
					sweep = null
					const was = press
					press = null
					carried = null
					if (was?.far === true) {
						showMark(null)
						guide([])
						spaced([])
						offer(StageMessage.GaveUp())
					}
				}
				const onEscape = (event: KeyboardEvent) => {
					if (event.key === "Escape" && (press?.far === true || sweep?.far === true)) {
						// this Escape ends the carry, or the box being dragged out, and nothing else
						event.stopPropagation()
						onTaken()
					}
				}
				window.addEventListener("pointermove", onDrag)
				window.addEventListener("keydown", onHeldKey)
				window.addEventListener("keyup", onHeldKey)
				window.addEventListener("pointerup", onUp)
				window.addEventListener("pointercancel", onTaken)
				window.addEventListener("pointerup", onLift)
				window.addEventListener("pointercancel", onLift)
				window.addEventListener("keydown", onEscape, true)
				// Where the selected layer is: read again whenever the plane is drawn again, the
				// stage changes size or a picture arrives, and said only when it moved.
				let last = ""
				let lastComputed = "{}"
				let lastView = ""
				let lastPins = ""
				let lastAlso = ""
				let lastSpots = "[[],null]"
				let lastLone = ""
				let lastGuided = ""
				let measuring = 0
				const measure = () => {
					measuring = 0
					const id = node.getAttribute("data-selected")
					const element =
						id === null ? null : node.querySelector(`[data-kind][data-layer="${CSS.escape(id)}"]`)
					const stage = node.getBoundingClientRect()
					const rect = element?.getBoundingClientRect()
					const box =
						rect === undefined
							? null
							: {
									x: Math.round(rect.left - stage.left),
									y: Math.round(rect.top - stage.top),
									width: Math.round(rect.width),
									height: Math.round(rect.height),
								}
					const lie = element === null || element === undefined ? null : lieOf(node, element)
					const said = JSON.stringify([box, lie])
					if (said !== last) {
						last = said
						offer(StageMessage.Measured({ box, lie }))
					}
					const values =
						element === null || element === undefined ? {} : computedOf(getComputedStyle(element))
					const computed = JSON.stringify(values)
					if (computed !== lastComputed) {
						lastComputed = computed
						offer(StageMessage.Computed({ values }))
					}
					const boxes = (node.getAttribute("data-also") ?? "")
						.split(" ")
						.filter((each) => each !== "")
						.flatMap((each) => {
							const held = node
								.querySelector(`[data-plane] [data-kind][data-layer="${CSS.escape(each)}"]`)
								?.getBoundingClientRect()
							return held === undefined
								? []
								: [
										{
											layer: each,
											box: {
												x: Math.round(held.left - stage.left),
												y: Math.round(held.top - stage.top),
												width: Math.round(held.width),
												height: Math.round(held.height),
											},
										},
									]
						})
					// the page's only frame, read where it is drawn while nothing is picked: what a save
					// of the page is sized by (KIR-252)
					const loneId = node.getAttribute("data-lone")
					const loneRect =
						loneId === null
							? undefined
							: node
									.querySelector(`[data-plane] [data-kind][data-layer="${CSS.escape(loneId)}"]`)
									?.getBoundingClientRect()
					const lone =
						loneRect === undefined
							? null
							: {
									x: Math.round(loneRect.left - stage.left),
									y: Math.round(loneRect.top - stage.top),
									width: Math.round(loneRect.width),
									height: Math.round(loneRect.height),
								}
					const loneSaid = JSON.stringify(lone)
					if (loneSaid !== lastLone) {
						lastLone = loneSaid
						offer(StageMessage.MeasuredLone({ box: lone }))
					}
					const guidedId = node.getAttribute("data-guided")
					const guidedRect =
						guidedId === null
							? undefined
							: node
									.querySelector(`[data-plane] [data-kind][data-layer="${CSS.escape(guidedId)}"]`)
									?.getBoundingClientRect()
					const guideBox =
						guidedRect === undefined
							? null
							: {
									x: Math.round(guidedRect.left - stage.left),
									y: Math.round(guidedRect.top - stage.top),
									width: Math.round(guidedRect.width),
									height: Math.round(guidedRect.height),
								}
					const guidedSaid = JSON.stringify(guideBox)
					if (guidedSaid !== lastGuided) {
						lastGuided = guidedSaid
						offer(StageMessage.MeasuredGuided({ box: guideBox }))
					}
					const spots = [id, ...boxes.map((each) => each.layer)].flatMap((each) => {
						const held =
							each === null
								? null
								: node.querySelector(`[data-plane] [data-kind][data-layer="${CSS.escape(each)}"]`)
						const spot = held !== null && isHtml(held) ? (spotOf(held) ?? spotOnPage(held)) : null
						return spot === null ? [] : [spot]
					})
					const picked = element ?? null
					const inFrame =
						picked !== null && isHtml(picked) && picked.getAttribute("data-kind") === "frame"
							? holdingOf(picked)
							: null
					const spotsSaid = JSON.stringify([spots, inFrame])
					if (spotsSaid !== lastSpots) {
						lastSpots = spotsSaid
						offer(StageMessage.MeasuredSpots({ spots, held: inFrame }))
					}
					const alsoSaid = JSON.stringify(boxes)
					if (alsoSaid !== lastAlso) {
						lastAlso = alsoSaid
						offer(StageMessage.MeasuredAlso({ boxes }))
					}
					const pins = (node.getAttribute("data-talked") ?? "")
						.split(" ")
						.filter((each) => each !== "")
						.flatMap((each) => {
							const held = node
								.querySelector(`[data-plane] [data-kind][data-layer="${CSS.escape(each)}"]`)
								?.getBoundingClientRect()
							return held === undefined
								? []
								: [
										{
											layer: each,
											x: Math.round(held.right - stage.left),
											y: Math.round(held.top - stage.top),
										},
									]
						})
					const pinned = JSON.stringify(pins)
					if (pinned !== lastPins) {
						lastPins = pinned
						offer(StageMessage.Pinned({ pins }))
					}
					// a frame put somewhere is out of the plane's own box, so each is measured by itself
					const boards = [
						...node.querySelectorAll("[data-plane] > * > [data-kind][data-layer]"),
					].flatMap((each) => {
						const { left, top, width, height } = each.getBoundingClientRect()
						return width === 0
							? []
							: [
									{
										x: Math.round(left - stage.left),
										y: Math.round(top - stage.top),
										width: Math.round(width),
										height: Math.round(height),
									},
								]
					})
					const viewed = {
						width: Math.round(stage.width),
						height: Math.round(stage.height),
						all: boards.length === 0 ? null : boxAround(boards),
						first: boards[0] ?? null,
					}
					const seen = JSON.stringify(viewed)
					if (seen !== lastView) {
						lastView = seen
						offer(StageMessage.Viewed(viewed))
					}
				}
				const soon = () => {
					if (measuring === 0) {
						measuring = requestAnimationFrame(measure)
					}
				}
				// the canvas hears its keys from the start, unless a field or a button has them
				if (document.activeElement === null || document.activeElement === document.body) {
					node.focus({ preventScroll: true })
				}
				const drawn = new MutationObserver(soon)
				drawn.observe(node, {
					attributes: true,
					childList: true,
					characterData: true,
					subtree: true,
				})
				const sized = new ResizeObserver(soon)
				sized.observe(node)
				// Where the pointer is, said at most every POINT_GAP: the last place always gets said.
				let at: { readonly x: number; readonly y: number } | null = null
				let over: string | null = null
				let saying = 0
				const say = () => {
					saying = 0
					offer(StageMessage.MovedPointer({ at, over }))
				}
				// With alt held, the distances from the selected layer to the one under the pointer.
				let gauged = "[]"
				const gauge = (lines: ReadonlyArray<Measure>) => {
					const said = JSON.stringify(lines)
					if (said !== gauged) {
						gauged = said
						offer(StageMessage.Measuring({ lines }))
					}
				}
				/** where the pointer was last, for alt pressed with it held still */
				let rested: PointerEvent | null = null
				const gauging = (event: PointerEvent, alt = event.altKey) => {
					const picked = node.getAttribute("data-selected")
					const from =
						picked === null
							? null
							: node.querySelector(`[data-plane] [data-layer="${CSS.escape(picked)}"]`)
					const under = document
						.elementFromPoint(event.clientX, event.clientY)
						?.closest("[data-plane] [data-kind][data-layer]")
					// over nothing, or over itself: how far it is from each edge of its frame
					const over =
						under === null || under === undefined || under === from
							? from?.parentElement?.closest("[data-plane] [data-kind][data-layer]")
							: under
					if (
						!alt ||
						// with the button down, alt carries a copy instead
						event.buttons !== 0 ||
						from === null ||
						over === null ||
						over === undefined
					) {
						return gauge([])
					}
					const stage = node.getBoundingClientRect()
					const boxOf = (element: Element) => {
						const rect = element.getBoundingClientRect()
						return {
							x: rect.left - stage.left,
							y: rect.top - stage.top,
							width: rect.width,
							height: rect.height,
						}
					}
					const zoom = Number(node.getAttribute("data-zoom") ?? "1") || 1
					gauge(distances(boxOf(from), boxOf(over), zoom))
				}
				// alt pressed or let go: the distances come and go with it, the pointer moved or not
				const onAltDown = (event: KeyboardEvent) => {
					if (event.key === "Alt" && rested !== null) {
						gauging(rested, true)
					}
				}
				const onAltUp = (event: KeyboardEvent) => {
					if (event.key === "Alt") {
						gauge([])
					}
				}
				// the layer a press would pick, said as it changes: while nothing is carried, and no
				// tool or pen is in hand. A finger points at nothing until it presses
				let hovered: string | null = null
				const hover = (layer: string | null) => {
					if (layer !== hovered) {
						hovered = layer
						offer(StageMessage.Hovered({ layer }))
					}
				}
				const hovering = (event: PointerEvent) => {
					const under = document.elementFromPoint(event.clientX, event.clientY)
					hover(
						event.buttons !== 0 ||
							event.pointerType === "touch" ||
							node.hasAttribute("data-armed") ||
							node.hasAttribute("data-panning") ||
							(under?.closest("[contenteditable]") ?? null) !== null
							? null
							: pressed(
									layersUnder(under),
									pickedOn(node),
									deeply(event) || node.hasAttribute("data-commenting"),
								),
					)
				}
				const onMove = (event: PointerEvent) => {
					const rect = node.getBoundingClientRect()
					rested = event
					gauging(event)
					hovering(event)
					at = { x: Math.round(event.clientX - rect.left), y: Math.round(event.clientY - rect.top) }
					over =
						document
							.elementFromPoint(event.clientX, event.clientY)
							?.closest("[data-plane] [data-kind='frame'][data-layer]")
							?.getAttribute("data-layer") ?? null
					if (saying === 0) {
						saying = window.setTimeout(say, POINT_GAP)
					}
				}
				const onLeave = () => {
					rested = null
					gauge([])
					hover(null)
					at = null
					over = null
					if (saying === 0) {
						saying = window.setTimeout(say, POINT_GAP)
					}
				}
				node.addEventListener("pointermove", onMove)
				window.addEventListener("keydown", onAltDown)
				window.addEventListener("keyup", onAltUp)
				node.addEventListener("pointerleave", onLeave)
				node.addEventListener("load", soon, true)
				node.addEventListener("wheel", onWheel, { passive: false })
				node.addEventListener("paste", onPaste)
				node.addEventListener("contextmenu", onContext)
				node.addEventListener("dragover", onFilesOver)
				node.addEventListener("drop", onFilesDropped)
				node.addEventListener("copy", onCopy)
				node.addEventListener("cut", onCopy)
				node.addEventListener("keydown", onKey)
				const letGo = held.listen()
				node.addEventListener("pointerdown", onDown)
				node.addEventListener("dblclick", onDouble)
				node.addEventListener("gesturestart", onGesture)
				// told of on the box scrolled alone: heard here on its way down to it
				node.addEventListener("scroll", onScrolled, true)
				return () => {
					cancelAnimationFrame(frame)
					cancelAnimationFrame(measuring)
					drawn.disconnect()
					sized.disconnect()
					window.clearTimeout(saying)
					window.removeEventListener("pointermove", onDrag)
					window.removeEventListener("keydown", onHeldKey)
					window.removeEventListener("keyup", onHeldKey)
					window.removeEventListener("pointerup", onUp)
					window.removeEventListener("pointercancel", onTaken)
					window.removeEventListener("pointerup", onLift)
					window.removeEventListener("pointercancel", onLift)
					window.removeEventListener("keydown", onEscape, true)
					node.removeEventListener("pointermove", onMove)
					window.removeEventListener("keydown", onAltDown)
					window.removeEventListener("keyup", onAltUp)
					node.removeEventListener("pointerleave", onLeave)
					node.removeEventListener("load", soon, true)
					node.removeEventListener("wheel", onWheel)
					node.removeEventListener("paste", onPaste)
					node.removeEventListener("contextmenu", onContext)
					node.removeEventListener("dragover", onFilesOver)
					node.removeEventListener("drop", onFilesDropped)
					node.removeEventListener("copy", onCopy)
					node.removeEventListener("cut", onCopy)
					node.removeEventListener("keydown", onKey)
					letGo()
					ahead.stop()
					node.removeEventListener("pointerdown", onDown)
					node.removeEventListener("dblclick", onDouble)
					node.removeEventListener("gesturestart", onGesture)
					node.removeEventListener("scroll", onScrolled, true)
				}
			}),
			(stop) => Effect.sync(stop),
		).pipe(Effect.andThen(Effect.never))
	}),
)

/**
 * Typing a text's words in place: the element takes the caret with its words selected, and
 * says what it holds as each key changes it, and again when the caret leaves. A page left with
 * the caret still in it says nothing more: the page keeps the words said once typing pauses.
 * Escape gives the typing up; Enter with the command key ends it. Its keys stay its own: the
 * canvas does not hear them. It says which part of the words is picked; with one picked, the
 * caret may go to the inspector to style it, and the typing goes on.
 */
export const TypeWords = Mount.makeStream(
	"DesignStage.TypeWords",
	{
		args: {
			layer: Schema.String,
			at: Schema.NullOr(Schema.Struct({ x: Schema.Finite, y: Schema.Finite })),
		},
	},
	(node: HTMLElement, { layer, at }) =>
		Stream.callback<StageMessage>((queue) => {
			const offer = (message: StageMessage) => Queue.offerUnsafe(queue, message)
			return Effect.acquireRelease(
				Effect.sync(() => {
					const waited = aheadOn(node)
					const ahead = waited?.opened(layer) ?? NOTHING_AHEAD
					const stop = hearTyping(node, {
						closed: (rich) => offer(StageMessage.ClosedText({ layer, ...rich })),
						typed: (rich) => offer(StageMessage.TypedText({ layer, ...rich })),
						picked: (part) => offer(StageMessage.PickedPart({ layer, ...part })),
						marked: (mark) => offer(StageMessage.MarkedPart({ layer, mark })),
					})
					node.focus()
					// double-clicked, the caret is where it was clicked; else, a text just made, its words
					// are picked to be typed over.
					// SEEN in the bug bash: a text double-clicked to mend a word opened with all its words
					// picked, and the first key typed took the place of every one
					const selection = globalThis.getSelection()
					const point = at === null ? null : caretAt(node, at)
					if (point !== null) {
						selection?.collapse(point.node, point.offset)
					} else {
						selection?.selectAllChildren(node)
					}
					if (ahead.words !== "") {
						// what was typed before it opened goes in as typed: the text says it, and it is kept
						// as any words typed are. Nothing else draws it: drawn by the page too, a letter
						// heard late put the text back to the words the page knew
						document.execCommand("insertText", false, ahead.words)
					}
					if (ahead.ended) {
						leaveText(node)
					}
					return () => {
						waited?.closed(layer)
						stop()
					}
				}),
				(stop) => Effect.sync(stop),
			).pipe(Effect.andThen(Effect.never))
		}),
)

/** The place in `node`'s words under a point on the screen, if it is in them. */
const caretAt = (
	node: HTMLElement,
	at: { readonly x: number; readonly y: number },
): { readonly node: Node; readonly offset: number } | null => {
	const position = document.caretPositionFromPoint(at.x, at.y)
	return position !== null && node.contains(position.offsetNode)
		? { node: position.offsetNode, offset: position.offset }
		: null
}

/** The address of a stored file: the only thing an image fetches. */
const STORED = /^\/api\/files\/[\w-]{1,80}$/u

const styles = stylex.create({
	handles: { position: "absolute", pointerEvents: "none" },
	// a speech mark at a layer's corner, the count of what is open on it
	/** a pin whose layer is gone: hollow, so it reads as about what is no longer there */
	strayPin: {
		backgroundColor: color.panel,
		color: color.accent,
		outlineWidth: 1.5,
		outlineStyle: "solid",
		outlineColor: color.accent,
		outlineOffset: -1.5,
	},
	pin: {
		position: "absolute",
		transform: "translate(-50%, -50%)",
		minWidth: 20,
		height: 20,
		paddingInline: 6,
		borderRadius: "10px 10px 10px 2px",
		borderWidth: 0,
		backgroundColor: color.accent,
		color: "white",
		fontSize: 11,
		fontWeight: 600,
		lineHeight: "20px",
		cursor: "pointer",
		boxShadow: "0 1px 3px rgb(0 0 0 / 0.35)",
	},
	// where a dragged layer would go: a line between layers, or a frame's whole box
	// the pen's sheet: over the whole canvas, taking every press while a path is drawn
	points: { position: "absolute", inset: 0, outline: "none", touchAction: "none" },
	pen: {
		position: "absolute",
		inset: 0,
		cursor: "crosshair",
		outline: "none",
		touchAction: "none",
	},
	penLines: { position: "absolute", inset: 0, width: "100%", height: "100%", overflow: "visible" },
	measures: {
		position: "absolute",
		inset: 0,
		width: "100%",
		height: "100%",
		pointerEvents: "none",
		overflow: "visible",
		stroke: "#f43f5e",
		strokeWidth: 1,
	},
	measureLabel: { fill: "#f43f5e", stroke: "none", fontSize: 11, fontWeight: 500 },
	guides: {
		position: "absolute",
		inset: 0,
		width: "100%",
		height: "100%",
		pointerEvents: "none",
		overflow: "visible",
		stroke: "#f43f5e",
		strokeWidth: 1,
	},
	marquee: {
		position: "absolute",
		pointerEvents: "none",
		backgroundColor: "color-mix(in srgb, var(--stage_sweep) 12%, transparent)",
		outlineStyle: "solid",
		outlineWidth: 1,
		outlineColor: color.accent,
		"--stage_sweep": color.accent,
	},
	drop: {
		position: "absolute",
		pointerEvents: "none",
		backgroundColor: "color-mix(in srgb, var(--stage_drop) 25%, transparent)",
		outlineStyle: "solid",
		outlineWidth: 1,
		outlineColor: color.accent,
		"--stage_drop": color.accent,
	},
	// someone else's pointer: its tip is the place, its flag says whose
	pointer: {
		position: "absolute",
		pointerEvents: "none",
		display: "flex",
		alignItems: "flex-start",
		transitionProperty: "left, top",
		transitionDuration: "80ms",
		transitionTimingFunction: "linear",
	},
	arrow: { width: 12, height: 16, clipPath: "polygon(0 0, 0 100%, 32% 74%, 100% 74%)" },
	flag: {
		marginBlockStart: 12,
		paddingInline: 4,
		borderRadius: 3,
		fontSize: 10,
		lineHeight: "14px",
		color: "#fff",
		whiteSpace: "nowrap",
	},
	handle: {
		position: "absolute",
		pointerEvents: "auto",
		touchAction: "none",
		backgroundColor: "transparent",
	},
	// the sides are lines to catch, not drawn, and mostly outside the layer: a thin one can still be
	// pressed to be carried
	left: { insetBlock: 0, left: -6, width: 8, cursor: "ew-resize" },
	right: { insetBlock: 0, right: -6, width: 8, cursor: "ew-resize" },
	top: { insetInline: 0, top: -6, height: 8, cursor: "ns-resize" },
	bottom: { insetInline: 0, bottom: -6, height: 8, cursor: "ns-resize" },
	"top-left": { top: -4, left: -4, cursor: "nwse-resize" },
	"top-right": { top: -4, right: -4, cursor: "nesw-resize" },
	"bottom-left": { bottom: -4, left: -4, cursor: "nesw-resize" },
	"bottom-right": { bottom: -4, right: -4, cursor: "nwse-resize" },
	size: {
		position: "absolute",
		transform: "translate(-50%, 10px)",
		margin: 0,
		paddingInline: 5,
		borderRadius: 4,
		backgroundColor: color.accent,
		color: "#ffffff",
		fontSize: 11,
		fontWeight: 500,
		lineHeight: "16px",
		fontVariantNumeric: "tabular-nums",
		whiteSpace: "nowrap",
		pointerEvents: "none",
	},
	turn: {
		left: "calc(50% - 5px)",
		// TURN_REACH above the layer, less half its own size: StyleX reads only literals here
		top: -25,
		width: 10,
		height: 10,
		borderRadius: "50%",
		cursor: "grab",
		// white in every theme: a handle sits on the design, which has no theme, and in the dark
		// one the panel's colour made it a dark dot on a white frame
		backgroundColor: "#ffffff",
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.accent,
	},
	corner: {
		width: 8,
		height: 8,
		backgroundColor: "#ffffff",
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.accent,
		borderRadius: 2,
	},
	// a text painted by its background has a clear color, which its caret would take
	typing: { userSelect: "text", cursor: "text", outlineStyle: "none", caretColor: color.accent },
	stage: {
		position: "relative",
		flex: 1,
		minWidth: 0,
		overflow: "hidden",
		backgroundColor: color.app,
		outlineStyle: "none",
		touchAction: "none",
		userSelect: "none",
		cursor: "default",
	},
	hand: { cursor: "grab" },
	commenting: { cursor: "crosshair" },
	plane: {
		position: "absolute",
		insetBlockStart: 0,
		insetInlineStart: 0,
		display: "flex",
		alignItems: "flex-start",
		gap: 80,
		transformOrigin: "0 0",
	},
	artboard: { position: "relative", flexShrink: 0 },
	label: {
		position: "absolute",
		insetBlockEnd: "100%",
		insetInlineStart: 0,
		margin: 0,
		paddingBlockEnd: 6,
		fontSize: font.base,
		color: color.muted,
		whiteSpace: "nowrap",
		transformOrigin: "0 100%",
		scale: "calc(1 / var(--stage_zoom))",
	},
	labelPicked: { color: color.accent },
	atWork: { display: "inline-flex", marginInlineStart: 6, verticalAlign: "middle" },
	// drawn at the same weight on screen whatever the zoom
	// a picture is as large as its styles say, as in a page of its own: the app's own rule that
	// keeps pictures inside what holds them is not the design's
	picture: { maxWidth: "none" },
	// with nothing in it, a frame that fits has the size it kept (FixedSize.ts): CSS reads that only
	// for a box whose size is contained
	frame: { contain: { default: null, ":empty": "size" } },
	picked: {
		outlineStyle: "solid",
		outlineColor: color.accent,
		outlineWidth: "calc(2px / var(--stage_zoom))",
		outlineOffset: "calc(-1px / var(--stage_zoom))",
	},
	placeholder: {
		backgroundColor: color.raised,
		borderWidth: 1,
		borderStyle: "dashed",
		borderColor: color.lineStrong,
		minWidth: 24,
		minHeight: 24,
	},
	// a layer of a kind this page was not made to know: a box that says so, until it is reloaded
	unknown: {
		display: "grid",
		placeItems: "center",
		padding: 8,
		minWidth: 120,
		minHeight: 48,
		boxSizing: "border-box",
		color: color.muted,
		fontSize: font.sm,
		textAlign: "center",
	},
})

/** The kinds of layer this page draws; any other word is a kind a newer writer made. */
const KNOWN: ReadonlySet<string> = new Set(KINDS)

/** What a layer of a kind this page does not know says, in its place. */
export const UNKNOWN_KIND = "Reload to see this layer"

const byPlace = (one: Layer, other: Layer) =>
	one.place < other.place ? -1 : one.place > other.place ? 1 : one.id < other.id ? -1 : 1

/** The layers of a page in the order they are drawn: top frames, and what is in each frame. */
export const arranged = (layers: ReadonlyArray<Layer>, page: string | undefined) => {
	const inside = new Map<string, Array<Layer>>()
	const tops: Array<Layer> = []
	for (const layer of layers) {
		if (layer.parent === null) {
			if (layer.page === page) {
				tops.push(layer)
			}
		} else {
			const held = inside.get(layer.parent) ?? []
			held.push(layer)
			inside.set(layer.parent, held)
		}
	}
	tops.sort(byPlace)
	for (const held of inside.values()) {
		held.sort(byPlace)
	}
	return { tops, inside: (frame: string): ReadonlyArray<Layer> => inside.get(frame) ?? [] }
}

/**
 * The page's only frame, when it has just one: what saving the page as a picture is, with nothing
 * picked (KIR-252). With none or several there is no one frame the page is.
 */
export const loneFrame = (
	layers: ReadonlyArray<Layer>,
	page: string | undefined,
): Layer | undefined => {
	const frames = arranged(layers, page).tops.filter(
		(each) => each.kind === "frame" && !each.deleted,
	)
	return frames.length === 1 ? frames[0] : undefined
}

/** Someone else's pointer over the stage. */
/**
 * Loads the fonts the design carries into the page's document, so its layers are drawn in them;
 * a font it stops carrying is taken out again. Only what the board let through is loaded: a
 * family it allows, from a file of the design's.
 */
export interface Pointer {
	readonly key: string
	/** what is being said there: see CursorChat.ts */
	readonly words?: string | undefined
	readonly name: string
	readonly color: string
	readonly x: number
	readonly y: number
}

/** A layer's own styles, with the outline of whoever else has it selected. */
const outlined = (held: Layer["styles"], ring: string): Layer["styles"] => ({
	...held,
	outline: `calc(2px / var(--stage_zoom)) solid ${ring}`,
	"outline-offset": "calc(-1px / var(--stage_zoom))",
})

/** A thin line around a layer: the one a press would pick, or a text in the frame picked. */
const lined = (held: Layer["styles"], line: "solid" | "dotted"): Layer["styles"] => ({
	...held,
	outline: `calc(1px / var(--stage_zoom)) ${line} ${String(color.accent)}`,
	"outline-offset": "calc(-1px / var(--stage_zoom))",
})

/** A hidden layer is kept and listed, but not drawn: nor is what is in it. */
const shown = (layers: ReadonlyArray<Layer>) => layers.filter((layer) => !layer.hidden)

export const Stage = <M, const C extends ReadonlyArray<View.Input<M, unknown>>>(
	h: Html.H<M>,
	options: {
		readonly camera: Camera
		readonly tops: ReadonlyArray<Layer>
		readonly inside: (frame: string) => ReadonlyArray<Layer>
		readonly selected: string | null
		/** the other layers selected with it, picked with shift */
		readonly also: ReadonlySet<string>
		/** the layer pointed at, here or in the list: a press would pick it */
		readonly hovered?: string | null
		/** a press picks the deepest layer, always */
		readonly deep?: boolean
		/** the comment tool is in hand: a press says where a comment goes */
		readonly commenting?: boolean
		/** the hand is the tool picked: a drag carries the view */
		readonly panning?: boolean
		/** the page's own color behind its layers, a CSS color or a token; none leaves the stage's */
		readonly background?: string | undefined
		/** the page's only frame while nothing is picked: measured where it is drawn */
		readonly lone?: string | null
		/** the frame whose layout guides are shown: measured where it is drawn */
		readonly guided?: string | null
		/** the page's ruler guides, where they stand on the stage: what is carried or sized meets them */
		readonly snapGuides?: { readonly xs: ReadonlyArray<number>; readonly ys: ReadonlyArray<number> }
		/** the layout guides are hidden: no frame offers them to what is carried */
		readonly guidesHidden?: boolean
		/** the design is archived: it is looked at, and no text of it opens */
		readonly archived?: boolean
		/** the text whose words are being typed in place */
		readonly typing: string | null
		/** how many clicks and double clicks for a text came to none: it gives the keys back (WordsAhead) */
		readonly refused?: number | undefined
		/** where that text was double-clicked, on the screen: its caret goes there */
		readonly caretAt?: { readonly x: number; readonly y: number } | null
		/**
		 * the words that text goes on drawing once some typed in it were kept, whatever the board
		 * holds since: drawn anew, its words and caret would be put back to them
		 */
		readonly shows?: Rich | undefined
		/** where a layer being dragged would go, in the stage's own pixels */
		readonly drop: Box | null
		/** the selected layer as HTML, for a copy or a cut; null when nothing is selected */
		readonly html: string | null
		/** the others' pointers on this page, in the stage's own pixels */
		readonly pointers: ReadonlyArray<Pointer>
		/** the bots at work in each top frame: each stands on the frame's label */
		readonly atWork?: ReadonlyMap<string, ReadonlyArray<AtWork>>
		/** bots at work stand still, for who asked for less motion */
		readonly calm?: boolean
		/** the layers the others have selected, each with that person's color */
		readonly theirs: ReadonlyMap<string, string>
		/** where the selected layer is, when it can be resized: its handles are drawn there */
		readonly handles: (Box & { readonly turn: number }) | null
		/** whether the handle that turns it is there too: several picked together are not turned as one */
		readonly turns?: boolean
		/** what is picked measures so much, said under the middle of its foot */
		readonly size?: { readonly x: number; readonly y: number; readonly words: string } | null
		/** the layers with open comments: how many, the first one, and what the layer is called */
		readonly talked: ReadonlyArray<{
			readonly layer: string
			readonly comment: string
			readonly count: number
			readonly label: string
		}>
		/** comments pinned to a point of the page, or whose layer is gone (`gone`): the stage's pixels */
		readonly strays?: ReadonlyArray<{
			readonly comment: string
			readonly label: string
			readonly gone: boolean
			readonly x: number
			readonly y: number
		}>
		/** the file's tokens: custom properties every layer may name */
		readonly tokens: ReadonlyArray<{ readonly name: string; readonly value: string }>
		/** the fonts the design carries, loaded for its layers to be drawn in */
		readonly fonts: Parameters<typeof fontSources>[0]
		/** where those layers were last measured to be */
		readonly pins: ReadonlyArray<{ readonly layer: string; readonly x: number; readonly y: number }>
		/** the box being drawn around frames to pick them; null when none is */
		readonly marquee: Box | null
		/** whether a shape's tool is in hand: a press then starts its box, and picks nothing */
		readonly armed: Shape | null
		/** where the layer being carried snapped, in the stage's pixels */
		readonly guides: ReadonlyArray<Guide>
		/** the distances shown while alt is held over a layer, in the stage's pixels */
		readonly measures: ReadonlyArray<Measure>
		/** the drawing whose points are being moved; null when none is */
		readonly points: PointsShown | null
		/** the path the pen is drawing; null when the pen is put away */
		readonly pen: PenShown | null
		readonly to: (message: StageMessage) => M
	},
	...overlay: C
) => {
	const { camera, selected } = options
	/** A layer's styles with the ring it is drawn in: picked, theirs, hovered or a text in a picked frame. */
	const ringed = (layer: Layer) => {
		const ring = options.also.has(layer.id) ? String(color.accent) : options.theirs.get(layer.id)
		return layer.id === selected
			? layer.styles
			: ring !== undefined
				? outlined(layer.styles, ring)
				: layer.id === options.hovered
					? lined(layer.styles, "solid")
					: layer.kind === "text" && layer.parent !== null && layer.parent === selected
						? lined(layer.styles, "dotted")
						: layer.styles
	}
	/** A layer as the element it is: what its styles hold that is no color is not drawn. */
	const styled = (layer: Layer) => drawnStyles(ringed(layer))
	/** A text's words, each part drawn differently in a span of its own. */
	const wordsDrawn = (rich: Rich): View.Children<M, never> =>
		piecesOf(rich).map(({ text, styles: own }) =>
			own.size === 0
				? text
				: h.span.attrs(runAttrs(own)).style(Object.fromEntries(own)).children(text),
		)
	const draw = (layer: Layer): View.Content<M, never> => {
		const element = h.div.key(layer.id).attrs({
			"data-layer": layer.id,
			"data-kind": layer.kind,
			"data-locked": layer.locked ? "" : undefined,
			// a frame's layout guides, for what is carried in it to meet
			"data-guides":
				layer.kind === "frame" && options.guidesHidden !== true
					? (layer.guides ?? undefined)
					: undefined,
			...sx(
				(layer.kind === "image" || layer.kind === "vector" || !KNOWN.has(layer.kind)) &&
					styles.placeholder,
				!KNOWN.has(layer.kind) && styles.unknown,
				layer.kind === "frame" && styles.frame,
				layer.id === selected && styles.picked,
			),
		})
		switch (layer.kind) {
			case "frame":
				return element.style(styled(layer)).children(shown(options.inside(layer.id)).map(draw))
			case "text":
				return layer.id === options.typing
					? // an element of its own while it is typed in, so the caret is given on its making
						h.div
							.key(`${layer.id}:typing`)
							.attrs({
								"data-layer": layer.id,
								"data-kind": layer.kind,
								contenteditable: "plaintext-only",
								...sx(styles.picked, styles.typing),
							})
							.onMount(
								TypeWords({
									layer: layer.id,
									at: options.caretAt ?? null,
								}).pipe(Mount.map(options.to)),
							)
							.style(unclamped(styled(layer)))
							.children(...wordsDrawn(options.shows ?? layer))
					: element.style(styled(layer)).children(...wordsDrawn(layer))
			case "image":
				// only a stored file is fetched: any other address is the empty box
				return STORED.test(layer.content)
					? h.img
							.key(layer.id)
							.attrs({
								"data-layer": layer.id,
								"data-kind": layer.kind,
								"data-locked": layer.locked ? "" : undefined,
								src: layer.content,
								alt: layer.name,
								draggable: "false",
								...sx(styles.picture, layer.id === selected && styles.picked),
							})
							.style(styled(layer))
					: element.attrs({ role: "img", "aria-label": layer.name }).style(styled(layer)).children()
			case "shader":
				// its own canvas, painted by Shade; until it is, and where it can't be, its colors
				return h.canvas
					.key(layer.id)
					.attrs({
						"data-layer": layer.id,
						"data-kind": layer.kind,
						"data-locked": layer.locked ? "" : undefined,
						role: "img",
						"aria-label": layer.name,
						...sx(styles.picture, layer.id === selected && styles.picked),
					})
					.onMount(Shade({ content: layer.content }))
					.style(
						Object.fromEntries([
							["background-image", stillOf(layer.content) ?? ""],
							...Object.entries(styled(layer)),
						]),
					)
			case "vector":
				// A drawing is shown as a picture of its markup, never as markup in the page: a
				// picture runs no script and fetches nothing, whatever the drawing holds.
				return layer.content.trimStart().startsWith("<svg")
					? h.img
							.key(layer.id)
							.attrs({
								"data-layer": layer.id,
								"data-kind": layer.kind,
								"data-locked": layer.locked ? "" : undefined,
								src: drawingSrc(layer.content),
								alt: layer.name,
								draggable: "false",
								...sx(styles.picture, layer.id === selected && styles.picked),
							})
							.style(styled(layer))
					: element.attrs({ role: "img", "aria-label": layer.name }).style(styled(layer)).children()
			default:
				// SEEN as a risk: a page from before a deploy could not read a design that held a new
				// kind. The layer is kept as it is, drawn as a box that says so, and written back unchanged
				return element.style(styled(layer)).children(UNKNOWN_KIND)
		}
	}
	return (
		h.div
			.ref(CanvasRef)
			.attrs({
				"data-armed": options.armed ?? undefined,
				"data-writing": options.typing ?? undefined,
				"data-refused": options.refused === undefined ? undefined : String(options.refused),
				"data-archived": options.archived === true ? "" : undefined,
				"data-deep": options.deep === true ? "" : undefined,
				"data-commenting": options.commenting === true ? "" : undefined,
				"data-panning": options.panning === true ? "" : undefined,
				role: "application",
				"aria-label": "Canvas",
				tabindex: "0",
				"data-selected": selected ?? undefined,
				"data-also": [...options.also].join(" ") || undefined,
				"data-lone": options.lone ?? undefined,
				"data-guided": options.guided ?? undefined,
				"data-zoom": String(camera.zoom),
				"data-snap-guides":
					options.snapGuides === undefined ? undefined : JSON.stringify(options.snapGuides),
				"data-background": options.background ?? "",
				"data-html": options.html ?? undefined,
				"data-talked": options.talked.map((each) => each.layer).join(" ") || undefined,
				...sx(
					styles.stage,
					options.panning === true && styles.hand,
					options.commenting === true && styles.commenting,
				),
			})
			.onMount(Track().pipe(Mount.map(options.to)))
			// a token the color names is defined here too: the stage is above the plane that holds them
			.style(
				options.background === undefined || options.background === ""
					? {}
					: {
							...Object.fromEntries(
								options.tokens.map((token) => [`--${token.name}`, token.value]),
							),
							backgroundColor: options.background,
						},
			)
			// Enter and Tab are told of by Track, which knows whether a button over the canvas has them
			.on("keydown", ({ key, code, meta, ctrl, shift, alt }) =>
				key === "Enter" || key === "Tab"
					? undefined
					: options.to(StageMessage.PressedStageKey({ key, code, mod: meta || ctrl, shift, alt })),
			)
			.children(
				h.div
					.attrs({ "data-plane": "", ...sx(styles.plane) })
					// each file with the weights and the slant it draws. SEEN: given its family alone, every
					// weight of a font was drawn as its regular one, here and nowhere else
					.onMount(CarryFonts({ fonts: [...fontSources(options.fonts)] }))
					.style({
						...DRAWN_STYLE,
						// the stage's own properties have an underscore, which no token's name has
						...Object.fromEntries(options.tokens.map((token) => [`--${token.name}`, token.value])),
						"--stage_zoom": String(camera.zoom),
						transform: `translate(${-camera.x * camera.zoom}px, ${-camera.y * camera.zoom}px) scale(${camera.zoom})`,
					})
					.children(
						shown(options.tops).map((layer) =>
							h.div
								.key(layer.id)
								.attrs(sx(styles.artboard))
								// a frame that has been put somewhere is there; one never moved waits in the row
								.style(onCanvas(layer.styles))
								.children(
									h.p
										.attrs({
											"data-layer": layer.id,
											...sx(styles.label, layer.id === selected && styles.labelPicked),
										})
										.children(
											layer.name === "" ? "Frame" : layer.name,
											(options.atWork?.get(layer.id) ?? []).map((each) =>
												h.span
													.key(`at-work:${each.bot}`)
													.attrs({
														role: "img",
														"aria-label": `${each.name} is working here`,
														title: `${each.name} is working here`,
														...sx(styles.atWork),
													})
													.children(
														BotFace(h, {
															bot: facing(each),
															size: "xs",
															state: options.calm === true ? "idle" : "working",
														}),
													),
											),
										),
									// its left and top are its board's: on the frame too they would move it twice
									// once it is made the origin of what is placed in it
									draw(unplaced(layer)),
								),
						),
					),
				// the selected layer's handles, over where it is drawn and turned as it is: its sides and
				// its corners, and above it the one that turns it
				options.handles !== null &&
					h.div
						.key("handles")
						.attrs(sx(styles.handles))
						.style({
							left: `${options.handles.x}px`,
							top: `${options.handles.y}px`,
							width: `${options.handles.width}px`,
							height: `${options.handles.height}px`,
							rotate: `${options.handles.turn}deg`,
						})
						.children(
							...EDGES.map((edge) =>
								h.div
									.key(edge)
									.attrs({
										"data-handle": edge,
										...sx(
											// The corners and the turn handle are drawn a few pixels wide, which a
											// pointer can hit and a finger cannot: a touch beside the corner carried
											// the layer, or picked the frame behind it. Where the pointer is a finger
											// the turn handle and this one corner answer from a finger's width around
											// their middle, drawn the same; all four would cover a small layer
											edge === "bottom-right" && touch.target,
											styles.handle,
											edge.includes("-") && styles.corner,
											styles[edge],
										),
									})
									.onMount(DragHandle({ edge }).pipe(Mount.map(options.to))),
							),
							options.turns !== false &&
								h.div
									.key("turn")
									.attrs({
										"data-handle": "turn",
										title: "Rotate, or with shift by 15°",
										...sx(touch.target, styles.handle, styles.turn),
									})
									.onMount(DragTurn().pipe(Mount.map(options.to))),
						),
				options.size !== undefined &&
					options.size !== null &&
					h.p
						.key("size")
						.attrs({ "aria-hidden": "true", "data-size": "", ...sx(styles.size) })
						.style({ left: `${options.size.x}px`, top: `${options.size.y}px` })
						.children(options.size.words),
				options.measures.length > 0 &&
					h.svg
						.key("measures")
						.attrs({ "aria-hidden": "true", ...sx(styles.measures) })
						.children(
							options.measures.flatMap((line, at) => [
								h.line.key(`line${at}`).attrs({
									x1: String(line.x1),
									y1: String(line.y1),
									x2: String(line.x2),
									y2: String(line.y2),
								}),
								h.svgText
									.key(`label${at}`)
									.attrs({
										x: String((line.x1 + line.x2) / 2 + (line.x1 === line.x2 ? 4 : 0)),
										y: String((line.y1 + line.y2) / 2 - (line.y1 === line.y2 ? 4 : 0)),
										...sx(styles.measureLabel),
									})
									.children(line.label),
							]),
						),
				options.guides.length > 0 &&
					h.svg
						.key("guides")
						.attrs({ "aria-hidden": "true", ...sx(styles.guides) })
						.children(
							options.guides.map((line, at) =>
								h.line.key(String(at)).attrs({
									x1: String(line.x1),
									y1: String(line.y1),
									x2: String(line.x2),
									y2: String(line.y2),
								}),
							),
						),
				options.marquee !== null &&
					h.div
						.key("marquee")
						.attrs(sx(styles.marquee))
						.style({
							left: `${options.marquee.x}px`,
							top: `${options.marquee.y}px`,
							width: `${options.marquee.width}px`,
							height: `${options.marquee.height}px`,
						}),
				options.drop !== null &&
					h.div
						.key("drop")
						.attrs(sx(styles.drop))
						.style({
							left: `${options.drop.x}px`,
							top: `${options.drop.y}px`,
							width: `${options.drop.width}px`,
							height: `${options.drop.height}px`,
						}),
				// a pin on each layer talked about, at its top right corner: it opens what was said
				options.talked.map((talk) => {
					const pin = options.pins.find((each) => each.layer === talk.layer)
					return (
						pin !== undefined &&
						h.button
							.key(`pin:${talk.layer}`)
							.attrs({
								type: "button",
								"aria-label": `${talk.count} open comment${talk.count === 1 ? "" : "s"} on ${talk.label}`,
								...sx(styles.pin),
							})
							.style({ left: `${pin.x}px`, top: `${pin.y}px` })
							.on("click", options.to(StageMessage.ClickedPin({ comment: talk.comment })))
							.children(String(talk.count))
					)
				}),
				// a pin at a point of the page, or left where a layer since deleted was: it opens what was said
				(options.strays ?? []).map((stray) =>
					h.button
						.key(`stray:${stray.comment}`)
						.attrs({
							type: "button",
							"aria-label": stray.gone
								? `Open comment on ${stray.label}, a layer since deleted`
								: `Open comment at a point on ${stray.label}`,
							...sx(styles.pin, stray.gone && styles.strayPin),
						})
						.style({ left: `${stray.x}px`, top: `${stray.y}px` })
						.on("click", options.to(StageMessage.ClickedPin({ comment: stray.comment })))
						.children("1"),
				),
				options.pointers.map((pointer) =>
					h.div
						.key(`pointer:${pointer.key}`)
						.attrs({
							role: "img",
							"aria-label": `${pointer.name}'s pointer`,
							...sx(styles.pointer),
						})
						.style({ left: `${pointer.x}px`, top: `${pointer.y}px` })
						.children(
							h.span.attrs(sx(styles.arrow)).style({ backgroundColor: pointer.color }),
							h.span
								.attrs(sx(styles.flag))
								.style({ backgroundColor: pointer.color })
								.children(pointer.name),
							pointer.words !== undefined && WordsHeard(h, pointer.words, pointer.color),
						),
				),
				options.pen !== null &&
					h.div
						.key("pen")
						.attrs({ role: "application", "aria-label": "Pen", tabindex: "0", ...sx(styles.pen) })
						.onMount(PenTrack().pipe(Mount.map(options.to)))
						.children(penLines(h, options.pen)),
				options.points !== null &&
					h.div
						.key("points")
						.attrs({
							role: "application",
							"aria-label": "Points",
							tabindex: "0",
							...sx(styles.points),
						})
						.onMount(PointTrack().pipe(Mount.map(options.to)))
						.children(pointLines(h, options.points)),
				...overlay,
			)
	)
}

/** The lines and the dots of the handles shown, over the path and under its points. */
const handleLines = <M>(h: Html.H<M>, { handles, points, current }: PointsShown) => {
	const from = current === null ? undefined : points[current]
	const accent = String(color.accent)
	return from === undefined
		? []
		: handles.flatMap(({ side, x, y }) => [
				h.path.key(`${side}:line`).attrs({
					d: `M${from.x} ${from.y}L${x} ${y}`,
					stroke: accent,
					"stroke-width": "1",
				}),
				h.circle.key(side).attrs({
					"data-side": side,
					cx: String(x),
					cy: String(y),
					r: "4",
					fill: "#ffffff",
					stroke: accent,
					"stroke-width": "1.5",
					"pointer-events": "all",
				}),
			])
}

/** A drawing's path being reshaped, and its points, each a handle to carry. */
const pointLines = <M>(h: Html.H<M>, shown: PointsShown) => {
	const accent = String(color.accent)
	return h.svg.attrs({ "aria-hidden": "true", ...sx(styles.penLines) }).children(
		h.path.attrs({ d: shown.path, fill: "none", stroke: accent, "stroke-width": "1.5" }),
		// the path itself, wide enough to press: a press on it puts a point there
		h.path.attrs({
			"data-path": "",
			d: shown.path,
			fill: "none",
			stroke: "transparent",
			"stroke-width": "10",
			"pointer-events": "stroke",
		}),
		// the handles of the point last pressed: each a line from it, and a dot to pull
		...handleLines(h, shown),
		...shown.points.map((point, index) =>
			h.rect.key(String(index)).attrs({
				"data-point": String(index),
				x: String(point.x - 4),
				y: String(point.y - 4),
				width: "8",
				height: "8",
				"data-current": index === shown.current ? "" : undefined,
				fill: index === shown.current ? accent : "#ffffff",
				stroke: accent,
				"stroke-width": "1.5",
				"pointer-events": "all",
			}),
		),
	)
}

/** The path so far, its points, and the handles being pulled out. */
const penLines = <M>(h: Html.H<M>, pen: PenShown) => {
	const accent = String(color.accent)
	return h.svg.attrs({ "aria-hidden": "true", ...sx(styles.penLines) }).children(
		h.path.attrs({ d: pen.path, fill: "none", stroke: accent, "stroke-width": "1.5" }),
		pen.handle !== null &&
			h.path.attrs({
				d: `M${pen.handle.x1} ${pen.handle.y1}L${pen.handle.x2} ${pen.handle.y2}`,
				stroke: accent,
				"stroke-width": "1",
			}),
		...pen.points.map((point, index) =>
			h.rect.attrs({
				x: String(point.x - 3.5),
				y: String(point.y - 3.5),
				width: "7",
				height: "7",
				fill: index === 0 && pen.closing ? accent : "#ffffff",
				stroke: accent,
				"stroke-width": "1.5",
			}),
		),
	)
}
