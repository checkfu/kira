import { Option, Schema } from "effect"
import { guidesIn } from "@kira/board/LayerGuides"
import { panBy, wheelZoom, zoomAt } from "../ui/uicontext/components/canvas/Camera.ts"
import type { Camera } from "../ui/uicontext/components/canvas/Camera.ts"
import { linesOf } from "./Snap.ts"
import { slotIn } from "./Flow.ts"
import type { Slot, Spot } from "./Flow.ts"
import { Edge } from "./Resize.ts"
import { isHtml } from "./LieOf.ts"
import { guideLines } from "./Guides.ts"
import type { Layer } from "./StageTypes.ts"

const SnapGuides = Schema.fromJsonString(
	Schema.Struct({ xs: Schema.Array(Schema.Finite), ys: Schema.Array(Schema.Finite) }),
)

/** The ruler guides the stage says it shows, in its pixels; none where it says nothing. */
const snapGuidesIn = (written: string | null) =>
	written === null
		? { xs: [], ys: [] }
		: Option.getOrElse(Schema.decodeOption(SnapGuides)(written), () => ({
				xs: [],
				ys: [],
			}))

/**
 * What a layer may snap to: its frame's edges and center, and those of the layers beside it,
 * all where they are drawn now, in the pixels of `stage`. A frame on the page snaps to nothing.
 */
export const snapsIn = (stage: Element, layer: Element) => {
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
export const EDGES = Edge.literals

/** Where a handle is pulled to, and the keys held. */
export type Pulled = Pick<
	PointerEvent,
	"clientX" | "clientY" | "shiftKey" | "altKey" | "metaKey" | "ctrlKey"
>

/** The keys that change how a drag goes while it lasts. */
export const MODIFIERS: ReadonlySet<string> = new Set(["Shift", "Alt", "Meta", "Control"])

/** The same place, with the keys held now. */
export const withKeys = ({ clientX, clientY }: Pulled, keys: KeyboardEvent): Pulled => ({
	clientX,
	clientY,
	shiftKey: keys.shiftKey,
	altKey: keys.altKey,
	metaKey: keys.metaKey,
	ctrlKey: keys.ctrlKey,
})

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
export const DRAG_START = 6

/** The least time between two reports of where the pointer is: under what the workspace passes on. */
export const POINT_GAP = 60

/** A long press, which the browser says as a right click with no right button. */
export const touched = (event: MouseEvent) =>
	"pointerType" in event && (event.pointerType === "touch" || event.pointerType === "pen")

export const isElement = (target: EventTarget | null): target is Element =>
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
export const onCanvasAt = (layer: Element | null | undefined): { x: number; y: number } | null => {
	const board = layer?.parentElement
	return board !== null &&
		board !== undefined &&
		isHtml(board) &&
		board.parentElement?.hasAttribute("data-plane") === true
		? { x: board.offsetLeft, y: board.offsetTop }
		: null
}

/** Where a frame on the page is on the canvas, and how large it is. */
export const spotOnPage = (frame: HTMLElement): Spot | null => {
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
export const middleOf = (
	event: PointerEvent,
	from: { readonly x: number; readonly y: number },
) => ({
	x: (from.x + event.clientX) / 2,
	y: (from.y + event.clientY) / 2,
})

/** Where a layer and each layer holding it start on the stage: the corner inside its border. */
export const homesOf = (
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

export const placedAt = (layer: Element | null | undefined): { x: number; y: number } | null => {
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

export const onScrolled = ({ target }: Event) => {
	if (isElement(target)) {
		const at = { left: target.scrollLeft, top: target.scrollTop }
		const to = unscrolled(getComputedStyle(target), at)
		if (to.left !== at.left || to.top !== at.top) {
			target.scrollTo(to)
		}
	}
}

/** The browser's own pinch would zoom the whole page. */
export const onGesture = (event: Event) => event.preventDefault()

/** What a component dragged from the panel carries, by its id. */
export const COMPONENT_DRAG = "application/x-kira-component"

/** What an icon dragged from the panel carries: the HTML that draws it. */
export const ICON_DRAG = "application/x-kira-icon"

// Files carried over the canvas may be let go on it; without this the browser would leave the
// design to show the file
export const onFilesOver = (event: DragEvent) => {
	const types = event.dataTransfer?.types
	if (["Files", COMPONENT_DRAG, ICON_DRAG].some((each) => types?.includes(each) === true)) {
		event.preventDefault()
		if (event.dataTransfer !== null) {
			event.dataTransfer.dropEffect = "copy"
		}
	}
}

/** A hidden layer is kept and listed, but not drawn: nor is what is in it. */
export const shown = (layers: ReadonlyArray<Layer>) => layers.filter((layer) => !layer.hidden)
