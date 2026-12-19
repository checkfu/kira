// The pen: a path drawn point by point over the canvas. A press puts a point down, a drag from it
// pulls its handles out into a curve, and Enter, Escape or a press on the first point ends the path.
// The path is kept in the canvas's own pixels while it is drawn, so panning or zooming between
// points moves nothing, and ends as a drawing in the frame its first point was put in: an svg,
// placed by offsets where it was drawn.
import { Effect, Queue, Schema, Stream } from "effect"
import { Mount } from "effect/ui"
import { lieOf } from "./LieOf.ts"

/**
 * A point of a path, and how far its outgoing handle reaches. The incoming one mirrors it, unless
 * the two were parted: then `ix` and `iy` are how far that one reaches.
 */
export const PenPoint = Schema.Struct({
	x: Schema.Finite,
	y: Schema.Finite,
	hx: Schema.Finite,
	hy: Schema.Finite,
	ix: Schema.optional(Schema.Finite),
	iy: Schema.optional(Schema.Finite),
})
export type PenPoint = typeof PenPoint.Type

/** A point's incoming handle, from the point. */
export const incoming = (point: PenPoint) => ({
	x: point.ix ?? -point.hx,
	y: point.iy ?? -point.hy,
})

/** Whether either of a point's handles reaches anywhere. */
export const smooth = (point: PenPoint) =>
	point.hx !== 0 || point.hy !== 0 || incoming(point).x !== 0 || incoming(point).y !== 0

/** Every place a path's points and their handles reach: its curves stay inside them. */
export const reaches = (points: ReadonlyArray<PenPoint>) =>
	points.flatMap((point) => {
		const into = incoming(point)
		return [
			{ x: point.x, y: point.y },
			{ x: point.x + point.hx, y: point.y + point.hy },
			{ x: point.x + into.x, y: point.y + into.y },
		]
	})

/** A drawing near a press, in the stage's pixels: where it lies, for the pen to find its ends. */
const PenDrawing = Schema.Struct({
	layer: Schema.String,
	box: Schema.Struct({
		x: Schema.Finite,
		y: Schema.Finite,
		width: Schema.Finite,
		height: Schema.Finite,
	}),
	lie: Schema.Struct({ width: Schema.Finite, height: Schema.Finite, turn: Schema.Finite }),
})
type PenDrawing = typeof PenDrawing.Type

/** Where a frame's inside starts on the stage, as the pen reads it from under the first point. */
const PenFrame = Schema.Struct({
	id: Schema.String,
	left: Schema.Finite,
	top: Schema.Finite,
	/** its border's left and top widths, in the frame's own pixels */
	borderLeft: Schema.Finite,
	borderTop: Schema.Finite,
})

/** What the pen tells the page, in the stage's own pixels. */
export const penMessages = {
	/** a press; with the frame under it, unlocked, for the path's first point */
	PenPressed: {
		x: Schema.Finite,
		y: Schema.Finite,
		frame: Schema.NullOr(PenFrame),
		/** shift: the line to it keeps to an eighth of a turn */
		shift: Schema.optional(Schema.Boolean),
		/** the drawings there, for the path's first point: an end of one is gone on from */
		drawings: Schema.optional(Schema.Array(PenDrawing)),
	},
	/**
	 * the pointer moved with the button held: the last point's handle reaches here, with shift at
	 * an eighth of a turn, and with alt parted from the one coming in
	 */
	PenDragged: {
		x: Schema.Finite,
		y: Schema.Finite,
		shift: Schema.optional(Schema.Boolean),
		alt: Schema.optional(Schema.Boolean),
	},
	PenReleased: {},
	/** the pointer moved with the button up; null when it left the stage */
	PenHovered: {
		at: Schema.NullOr(Schema.Struct({ x: Schema.Finite, y: Schema.Finite })),
		shift: Schema.optional(Schema.Boolean),
	},
	/** Enter, Escape or Backspace, pressed while drawing */
	PenKey: { key: Schema.String },
} as const

/** How near the first point a press closes the path, in the stage's pixels. */
export const CLOSE_REACH = 8

/** How wide a drawn path's line is, in the canvas's pixels. */
const STROKE_WIDTH = 2

const STROKE = "#18181b"

/** A number for a path: two decimals at most, and no "-0". */
const n = (value: number) => {
	const rounded = Math.round(value * 100) / 100
	return String(rounded === 0 ? 0 : rounded)
}

const segment = (from: PenPoint, to: PenPoint) => {
	const into = incoming(to)
	return from.hx === 0 && from.hy === 0 && into.x === 0 && into.y === 0
		? `L${n(to.x)} ${n(to.y)}`
		: `C${n(from.x + from.hx)} ${n(from.y + from.hy)} ${n(to.x + into.x)} ${n(to.y + into.y)} ${n(to.x)} ${n(to.y)}`
}

/** A path's d attribute: straight between points without handles, curved through those with. */
export const pathOf = (points: ReadonlyArray<PenPoint>, closed: boolean): string => {
	const [first] = points
	if (first === undefined) {
		return ""
	}
	const steps = points.slice(1).map((point, index) => segment(points[index] ?? first, point))
	const last = points.at(-1) ?? first
	const back = closed && points.length > 2 ? [segment(last, first), "Z"] : []
	return [`M${n(first.x)} ${n(first.y)}`, ...steps, ...back].join(" ")
}

const escapeAttr = (text: string) =>
	text.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;")

/**
 * A path as the HTML a paste draws: a drawing placed by offsets from `origin`, the top left of its
 * frame's inside, sized to hold its points and handles with room for its line.
 */
export const drawingOf = (
	points: ReadonlyArray<PenPoint>,
	closed: boolean,
	origin: { readonly x: number; readonly y: number },
): string => {
	const reach = reaches(points)
	const pad = STROKE_WIDTH
	const minX = Math.min(...reach.map((each) => each.x)) - pad
	const minY = Math.min(...reach.map((each) => each.y)) - pad
	const width = Math.max(1, Math.ceil(Math.max(...reach.map((each) => each.x)) + pad - minX))
	const height = Math.max(1, Math.ceil(Math.max(...reach.map((each) => each.y)) + pad - minY))
	const local = points.map((point) => ({ ...point, x: point.x - minX, y: point.y - minY }))
	const left = Math.round(minX - origin.x)
	const top = Math.round(minY - origin.y)
	const svg =
		`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" fill="none" ` +
		`stroke="${STROKE}" stroke-width="${STROKE_WIDTH}" stroke-linecap="round" stroke-linejoin="round">` +
		`<path d="${escapeAttr(pathOf(local, closed))}"/></svg>`
	return (
		`<div data-kind="vector" data-name="Path" style="position: absolute; left: ${left}px; top: ${top}px; ` +
		`width: ${width}px; height: ${height}px">${svg}</div>`
	)
}

/** Around a path drawn where no frame was: the room a frame of its own leaves about it. */
const AROUND_PATH = 16

/**
 * A path drawn where no frame was, as a frame of its own about it: the frame is as large as the
 * drawing and its room, placed on the page where the points were, and the drawing sits in it at
 * that room from its corner.
 */
export const framedDrawingOf = (
	points: ReadonlyArray<PenPoint>,
	closed: boolean,
	name: string,
): string => {
	const reach = reaches(points)
	const pad = STROKE_WIDTH + AROUND_PATH
	const minX = Math.min(...reach.map((each) => each.x)) - pad
	const minY = Math.min(...reach.map((each) => each.y)) - pad
	const width = Math.ceil(Math.max(...reach.map((each) => each.x)) + pad - minX)
	const height = Math.ceil(Math.max(...reach.map((each) => each.y)) + pad - minY)
	const corner = { x: Math.floor(minX), y: Math.floor(minY) }
	return (
		`<div data-kind="frame" data-around="" data-name="${escapeAttr(name)}" style="position: relative; ` +
		`left: ${corner.x}px; top: ${corner.y}px; ` +
		`width: ${width}px; height: ${height}px; background-color: #ffffff">` +
		`${drawingOf(points, closed, corner)}</div>`
	)
}

export interface PenShown {
	readonly path: string
	readonly points: ReadonlyArray<{ readonly x: number; readonly y: number }>
	/** the handles of the point being pulled out, end to end */
	readonly handle: {
		/** the end of the one coming in, then of the one going out */
		readonly x1: number
		readonly y1: number
		readonly x2: number
		readonly y2: number
	} | null
	/** a press now would close the path on its first point */
	readonly closing: boolean
}

/** The pen's path as its sheet shows it: in the stage's pixels, with a line on to the pointer. */
export const penShown = (
	pen: {
		readonly points: ReadonlyArray<PenPoint>
		readonly at: { readonly x: number; readonly y: number } | null
		readonly held: boolean
	},
	camera: { readonly x: number; readonly y: number; readonly zoom: number },
): PenShown => {
	const onStage = (point: PenPoint): PenPoint => ({
		x: (point.x - camera.x) * camera.zoom,
		y: (point.y - camera.y) * camera.zoom,
		hx: point.hx * camera.zoom,
		hy: point.hy * camera.zoom,
		...(point.ix === undefined || point.iy === undefined
			? {}
			: { ix: point.ix * camera.zoom, iy: point.iy * camera.zoom }),
	})
	const points = pen.points.map(onStage)
	const [first] = points
	const last = points.at(-1)
	const into = last === undefined ? { x: 0, y: 0 } : incoming(last)
	const at = pen.held ? null : pen.at
	const closing =
		first !== undefined &&
		at !== null &&
		points.length > 2 &&
		Math.hypot(first.x - at.x, first.y - at.y) <= CLOSE_REACH
	return {
		path: pathOf(at === null ? points : [...points, { ...at, hx: 0, hy: 0 }], false),
		points,
		handle:
			last === undefined || !smooth(last)
				? null
				: {
						x1: last.x + into.x,
						y1: last.y + into.y,
						x2: last.x + last.hx,
						y2: last.y + last.hy,
					},
		closing,
	}
}

type PenMessage =
	| {
			readonly _tag: "PenPressed"
			readonly x: number
			readonly y: number
			readonly frame: typeof PenFrame.Type | null
			readonly shift?: boolean
			readonly drawings?: ReadonlyArray<PenDrawing>
	  }
	| {
			readonly _tag: "PenDragged"
			readonly x: number
			readonly y: number
			readonly shift?: boolean
			readonly alt?: boolean
	  }
	| { readonly _tag: "PenReleased" }
	| {
			readonly _tag: "PenHovered"
			readonly at: { readonly x: number; readonly y: number } | null
			readonly shift: boolean
	  }
	| { readonly _tag: "PenKey"; readonly key: string }

const frameUnder = (x: number, y: number, stage: DOMRect) => {
	// the outermost frame there, not a rectangle drawn in it
	const frame = document
		.elementsFromPoint(x, y)
		.findLast((each) =>
			each.matches('[data-plane] [data-kind="frame"][data-layer]:not([data-locked])'),
		)
	const id = frame?.getAttribute("data-layer")
	if (frame === undefined || id === null || id === undefined) {
		return null
	}
	const rect = frame.getBoundingClientRect()
	const style = getComputedStyle(frame)
	return {
		id,
		left: rect.left - stage.left,
		top: rect.top - stage.top,
		borderLeft: Number.parseFloat(style.borderLeftWidth) || 0,
		borderTop: Number.parseFloat(style.borderTopWidth) || 0,
	}
}

/** The drawings whose box a press is in, or so near that an end at its edge is within reach. */
const drawingsNear = (stage: Element, event: PointerEvent): ReadonlyArray<PenDrawing> => {
	const origin = stage.getBoundingClientRect()
	return [
		...stage.querySelectorAll('[data-plane] [data-kind="vector"][data-layer]:not([data-locked])'),
	].flatMap((each) => {
		const rect = each.getBoundingClientRect()
		return event.clientX < rect.left - CLOSE_REACH ||
			event.clientX > rect.right + CLOSE_REACH ||
			event.clientY < rect.top - CLOSE_REACH ||
			event.clientY > rect.bottom + CLOSE_REACH
			? []
			: [
					{
						layer: each.getAttribute("data-layer") ?? "",
						box: {
							x: rect.left - origin.left,
							y: rect.top - origin.top,
							width: rect.width,
							height: rect.height,
						},
						lie: lieOf(stage, each),
					},
				]
	})
}

/** Where a pointer is on the stage the sheet lies on, in the stage's pixels. */
const onStage = (sheet: Element, event: PointerEvent) => {
	const stage = (sheet.parentElement ?? sheet).getBoundingClientRect()
	return { x: event.clientX - stage.left, y: event.clientY - stage.top, stage }
}

/**
 * Follows the pointer over the pen's sheet, which lies on the stage: presses, drags and moves, in
 * the stage's pixels, and the keys that end or step back a path. The sheet takes focus, and keeps
 * its keys from the canvas, whose Backspace would delete the selected layer.
 */
export const PenTrack = Mount.makeStream("DesignPen.Track", {}, (node: HTMLElement) =>
	Stream.callback<PenMessage>((queue) => {
		const offer = (message: PenMessage) => Queue.offerUnsafe(queue, message)
		let held = false
		const onDown = (event: PointerEvent) => {
			if (event.button !== 0) {
				return
			}
			event.preventDefault()
			node.setPointerCapture(event.pointerId)
			held = true
			const { x, y, stage } = onStage(node, event)
			offer({
				_tag: "PenPressed",
				x,
				y,
				frame: frameUnder(event.clientX, event.clientY, stage),
				shift: event.shiftKey,
				drawings: drawingsNear(node.parentElement ?? node, event),
			})
		}
		const onMove = (event: PointerEvent) => {
			const { x, y } = onStage(node, event)
			offer(
				held
					? { _tag: "PenDragged", x, y, shift: event.shiftKey, alt: event.altKey }
					: { _tag: "PenHovered", at: { x, y }, shift: event.shiftKey },
			)
		}
		const onUp = () => {
			if (held) {
				held = false
				offer({ _tag: "PenReleased" })
			}
		}
		const onLeave = () => {
			if (!held) {
				offer({ _tag: "PenHovered", at: null, shift: false })
			}
		}
		const onKey = (event: KeyboardEvent) => {
			if (event.key === "Enter" || event.key === "Escape" || event.key === "Backspace") {
				event.preventDefault()
				event.stopPropagation()
				offer({ _tag: "PenKey", key: event.key })
			}
		}
		return Effect.acquireRelease(
			Effect.sync(() => {
				node.addEventListener("pointerdown", onDown)
				node.addEventListener("pointermove", onMove)
				node.addEventListener("pointerup", onUp)
				node.addEventListener("pointercancel", onUp)
				node.addEventListener("pointerleave", onLeave)
				node.addEventListener("keydown", onKey)
				node.focus()
			}),
			() =>
				Effect.sync(() => {
					node.removeEventListener("pointerdown", onDown)
					node.removeEventListener("pointermove", onMove)
					node.removeEventListener("pointerup", onUp)
					node.removeEventListener("pointercancel", onUp)
					node.removeEventListener("pointerleave", onLeave)
					node.removeEventListener("keydown", onKey)
				}),
		)
	}),
)
