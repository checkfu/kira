// Moving the points of a drawn path. A drawing holding one path the pen could have drawn (moves,
// lines and curves, closed or not) reads back as the pen's points; a point moved is written back
// into that path, and the drawing's viewBox fits itself around the points again, so nothing is
// cut off and the rest stays where it was drawn. Any other drawing has no points to move.
import { Effect, Queue, Schema, Stream } from "effect"
import { Mount } from "effect/ui"
import { lookOf, viewBoxOf } from "./Drawing.ts"
import { pathOf } from "./Pen.ts"
import type { PenPoint } from "./Pen.ts"
import { along, onStage } from "./Turn.ts"
import type { Lie } from "./Turn.ts"

const NUMBER = String.raw`-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?`
const STEP = new RegExp(String.raw`([MLCZ])((?:\s*,?\s*${NUMBER})*)`, "giu")
const PATH = /<path\b[^>]*?\sd\s*=\s*("[^"]*"|'[^']*')[^>]*>/giu

/** A path's points, as the pen keeps them, and whether it closes; undefined when the pen couldn't have drawn it. */
export const pointsOf = (
	d: string,
): { readonly points: ReadonlyArray<PenPoint>; readonly closed: boolean } | undefined => {
	const steps = [...d.matchAll(STEP)].map((step) => ({
		kind: (step[1] ?? "").toUpperCase(),
		numbers: (step[2] ?? "").match(new RegExp(NUMBER, "giu"))?.map(Number) ?? [],
	}))
	// every character of it read: a step the pen never writes means another hand drew it
	if (d.replaceAll(STEP, "").trim() !== "" || steps[0]?.kind !== "M") {
		return undefined
	}
	const points: Array<PenPoint> = []
	let closed = false
	for (const { kind, numbers } of steps) {
		const last = points.at(-1)
		if (closed) {
			return undefined
		}
		if (kind === "M" && numbers.length === 2 && last === undefined) {
			points.push({ x: numbers[0] ?? 0, y: numbers[1] ?? 0, hx: 0, hy: 0 })
		} else if (kind === "L" && numbers.length === 2 && last !== undefined) {
			points.push({ x: numbers[0] ?? 0, y: numbers[1] ?? 0, hx: 0, hy: 0 })
		} else if (kind === "C" && numbers.length === 6 && last !== undefined) {
			const [x1 = 0, y1 = 0, x2 = 0, y2 = 0, x = 0, y = 0] = numbers
			// the step's first handle is the point before's, going out; its second, this one's coming in
			points[points.length - 1] = { ...last, hx: x1 - last.x, hy: y1 - last.y }
			points.push({ x, y, hx: x - x2, hy: y - y2 })
		} else if (kind === "Z" && numbers.length === 0 && points.length > 2) {
			closed = true
		} else {
			return undefined
		}
	}
	// a closed path came back to its first point before closing: that point is the first
	const first = points[0]
	const end = points.at(-1)
	if (
		closed &&
		first !== undefined &&
		end !== undefined &&
		end.x === first.x &&
		end.y === first.y
	) {
		points.pop()
		points[0] = { ...first, hx: end.hx, hy: end.hy }
	}
	return { points, closed }
}

/** A drawing's one path, with its points, and the viewBox they are in; undefined for any other drawing. */
export const pathIn = (content: string) => {
	const paths = [...content.matchAll(PATH)]
	const box = viewBoxOf(content)
	const d = paths[0]?.[1]?.slice(1, -1)
	const read = paths.length === 1 && d !== undefined ? pointsOf(d) : undefined
	return read === undefined || box === undefined ? undefined : { ...read, box }
}

/** How far outside its points a drawing keeps room, for its line and the line's round ends. */
const roomOf = (content: string) => {
	const width = Number.parseFloat(lookOf(content)?.["stroke-width"] || "1")
	return Math.ceil((Number.isFinite(width) ? width : 1) / 2) + 1
}

/** A drawing reshaped, and where its new viewBox is in the old one's units. */
export interface Reshaped {
	readonly content: string
	readonly box: {
		readonly x: number
		readonly y: number
		readonly width: number
		readonly height: number
	}
}

/**
 * The drawing with its path's points moved, its viewBox fit around them again, and where that
 * viewBox now is in the old one's units, for the drawing's layer to move and size by.
 */
export const reshaped = (
	content: string,
	points: ReadonlyArray<PenPoint>,
	closed: boolean,
): Reshaped => {
	const was = viewBoxOf(content) ?? { x: 0, y: 0, width: 1, height: 1 }
	const reach = points.flatMap((point) => [
		{ x: point.x, y: point.y },
		{ x: point.x + point.hx, y: point.y + point.hy },
		{ x: point.x - point.hx, y: point.y - point.hy },
	])
	const room = roomOf(content)
	const minX = Math.floor(Math.min(...reach.map((each) => each.x)) - room)
	const minY = Math.floor(Math.min(...reach.map((each) => each.y)) - room)
	const width = Math.max(1, Math.ceil(Math.max(...reach.map((each) => each.x)) + room - minX))
	const height = Math.max(1, Math.ceil(Math.max(...reach.map((each) => each.y)) + room - minY))
	const local = points.map((point) => ({ ...point, x: point.x - minX, y: point.y - minY }))
	const d = pathOf(local, closed)
	const written = content
		.replaceAll(PATH, (whole: string, quoted: string) => whole.replace(quoted, `"${d}"`))
		.replace(/(<svg\b[^>]*?\sviewBox\s*=\s*)("[^"]*"|'[^']*')/u, `$1"0 0 ${width} ${height}"`)
	return { content: written, box: { x: minX - was.x, y: minY - was.y, width, height } }
}

/** How many samples of a stretch of path are tried to find the place nearest a press. */
const SAMPLES = 24

/** Where a stretch of path is, and which way it runs, a share `t` of the way along it. */
const along3 = (from: PenPoint, to: PenPoint, t: number) => {
	const u = 1 - t
	const [ax, ay, bx, by] = [from.x + from.hx, from.y + from.hy, to.x - to.hx, to.y - to.hy]
	const place = (p0: number, p1: number, p2: number, p3: number) =>
		u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3
	const run = (p0: number, p1: number, p2: number, p3: number) =>
		3 * u * u * (p1 - p0) + 6 * u * t * (p2 - p1) + 3 * t * t * (p3 - p2)
	return {
		x: place(from.x, ax, bx, to.x),
		y: place(from.y, ay, by, to.y),
		dx: run(from.x, ax, bx, to.x),
		dy: run(from.y, ay, by, to.y),
	}
}

/** To a hundredth, and never a negative nothing. */
const hundredth = (value: number) => Math.round(value * 100) / 100 || 0

/** The points with one more, and which it is. */
export interface Added {
	readonly points: ReadonlyArray<PenPoint>
	readonly index: number
}

/**
 * The path with a point more, on it where it comes nearest `at`. On a straight stretch nothing
 * else changes. On a curve the new point leans the way the curve ran there; a point keeps one
 * handle for both its sides, so its neighbours stay as they were and the curve near it may shift
 * a little. Undefined for a path with no stretch to put it on.
 */
export const withPoint = (
	points: ReadonlyArray<PenPoint>,
	closed: boolean,
	at: { readonly x: number; readonly y: number },
): Added | undefined => {
	const stretches = points.length - (closed && points.length > 2 ? 0 : 1)
	let best: { index: number; point: PenPoint; far: number } | undefined
	for (let index = 0; index < stretches; index += 1) {
		const from = points[index]
		const to = points[(index + 1) % points.length]
		if (from === undefined || to === undefined) {
			continue
		}
		const straight = from.hx === 0 && from.hy === 0 && to.hx === 0 && to.hy === 0
		for (let step = 1; step < SAMPLES; step += 1) {
			const t = step / SAMPLES
			const on = along3(from, to, t)
			const far = Math.hypot(on.x - at.x, on.y - at.y)
			if (best === undefined || far < best.far) {
				const lean = straight ? 0 : Math.min(t, 1 - t) / 3
				best = {
					index: index + 1,
					far,
					point: {
						x: hundredth(on.x),
						y: hundredth(on.y),
						hx: hundredth(on.dx * lean),
						hy: hundredth(on.dy * lean),
					},
				}
			}
		}
	}
	return best === undefined
		? undefined
		: {
				points: [...points.slice(0, best.index), best.point, ...points.slice(best.index)],
				index: best.index,
			}
}

/** The path without one of its points; undefined when too few would be left to be a path. */
export const withoutPoint = (
	points: ReadonlyArray<PenPoint>,
	closed: boolean,
	index: number,
): ReadonlyArray<PenPoint> | undefined =>
	index < 0 || index >= points.length || points.length <= (closed ? 3 : 2)
		? undefined
		: points.filter((_, at) => at !== index)

interface Placed {
	readonly x: number
	readonly y: number
	readonly width: number
	readonly height: number
}

/** A place on the stage as a place in the drawing's own units, however the drawing is turned. */
export const inDrawing = (
	lie: Lie,
	box: Placed,
	drawn: Placed,
	x: number,
	y: number,
): { readonly x: number; readonly y: number } | undefined => {
	if (lie.width === 0 || lie.height === 0) {
		return undefined
	}
	const by = along(lie, x - (box.x + box.width / 2), y - (box.y + box.height / 2))
	return {
		x: drawn.x + drawn.width / 2 + (by.dx * drawn.width) / lie.width,
		y: drawn.y + drawn.height / 2 + (by.dy * drawn.height) / lie.height,
	}
}

/** A drawing's path whose points are being moved, in the stage's pixels. */
export interface PointsShown {
	readonly path: string
	readonly points: ReadonlyArray<{ readonly x: number; readonly y: number }>
	/** the point last pressed: the one a delete takes away */
	readonly current: number | null
}

/** A drawing's points as their sheet shows them: in the stage's pixels, where it is drawn. */
export const pointsShown = (
	model: {
		readonly pathPoints: {
			readonly layer: string
			readonly closed: boolean
			readonly points: ReadonlyArray<PenPoint>
			readonly current: number | null
		} | null
		readonly selected: string | null
		readonly box: {
			readonly x: number
			readonly y: number
			readonly width: number
			readonly height: number
		} | null
		readonly lie: Lie | null
	},
	layers: ReadonlyArray<{ readonly id: string; readonly content: string }>,
): PointsShown | null => {
	const editing = model.pathPoints
	const layer = layers.find((each) => each.id === editing?.layer)
	const read = layer === undefined ? undefined : pathIn(layer.content)
	const { box, lie } = model
	if (
		editing === null ||
		editing.layer !== model.selected ||
		read === undefined ||
		box === null ||
		lie === null
	) {
		return null
	}
	// from the drawing's middle along its own sides, then turned as it is drawn
	const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
	const across = lie.width / read.box.width
	const down = lie.height / read.box.height
	const shown = editing.points.map((point) => {
		const at = onStage(
			lie,
			middle,
			(point.x - read.box.x - read.box.width / 2) * across,
			(point.y - read.box.y - read.box.height / 2) * down,
		)
		const handle = onStage(lie, { x: 0, y: 0 }, point.hx * across, point.hy * down)
		return { ...at, hx: handle.x, hy: handle.y }
	})
	return {
		path: pathOf(shown, editing.closed),
		points: shown.map(({ x, y }) => ({ x, y })),
		current: editing.current,
	}
}

/** What moving points tells the page: a point pressed, the pointer since then, in the stage's pixels. */
export const pointMessages = {
	PointPressed: { index: Schema.Int },
	PointDragged: { dx: Schema.Finite, dy: Schema.Finite },
	PointReleased: {},
	/** a press on the path between its points, in the stage's pixels: a point more there, carried */
	PointAdded: { x: Schema.Finite, y: Schema.Finite },
	/** Backspace or Delete: the point last pressed is taken away */
	PointDeleted: {},
	/** a press away from the path, or Enter or Escape: done moving points */
	PointsDone: {},
} as const

type PointMessage =
	| { readonly _tag: "PointPressed"; readonly index: number }
	| { readonly _tag: "PointDragged"; readonly dx: number; readonly dy: number }
	| { readonly _tag: "PointReleased" }
	| { readonly _tag: "PointAdded"; readonly x: number; readonly y: number }
	| { readonly _tag: "PointDeleted" }
	| { readonly _tag: "PointsDone" }

/**
 * The points' sheet: a press on a point carries it, a press on the path between them puts a point
 * there and carries that, Backspace takes the last one pressed away, a press anywhere else is done.
 */
export const PointTrack = Mount.makeStream("Design.PointTrack", {}, (node: HTMLElement) =>
	Stream.callback<PointMessage>((queue) => {
		const offer = (message: PointMessage) => Queue.offerUnsafe(queue, message)
		let held: { x: number; y: number } | null = null
		const onDown = (event: PointerEvent) => {
			if (event.button !== 0) {
				return
			}
			event.preventDefault()
			const under = document.elementFromPoint(event.clientX, event.clientY)
			const index = Number(under?.closest("[data-point]")?.getAttribute("data-point") ?? Number.NaN)
			if (!Number.isInteger(index) && (under?.closest("[data-path]") ?? null) === null) {
				offer({ _tag: "PointsDone" })
				return
			}
			held = { x: event.clientX, y: event.clientY }
			node.setPointerCapture(event.pointerId)
			if (Number.isInteger(index)) {
				offer({ _tag: "PointPressed", index })
			} else {
				const sheet = node.getBoundingClientRect()
				offer({
					_tag: "PointAdded",
					x: event.clientX - sheet.left,
					y: event.clientY - sheet.top,
				})
			}
		}
		const onMove = (event: PointerEvent) => {
			if (held !== null) {
				offer({ _tag: "PointDragged", dx: event.clientX - held.x, dy: event.clientY - held.y })
			}
		}
		const onUp = () => {
			if (held !== null) {
				held = null
				offer({ _tag: "PointReleased" })
			}
		}
		const onKey = (event: KeyboardEvent) => {
			if (event.key === "Escape" || event.key === "Enter") {
				event.preventDefault()
				event.stopPropagation()
				offer({ _tag: "PointsDone" })
			} else if (event.key === "Backspace" || event.key === "Delete") {
				event.preventDefault()
				event.stopPropagation()
				offer({ _tag: "PointDeleted" })
			}
		}
		return Effect.acquireRelease(
			Effect.sync(() => {
				node.addEventListener("pointerdown", onDown)
				node.addEventListener("pointermove", onMove)
				node.addEventListener("pointerup", onUp)
				node.addEventListener("pointercancel", onUp)
				node.addEventListener("keydown", onKey)
				node.focus()
			}),
			() =>
				Effect.sync(() => {
					node.removeEventListener("pointerdown", onDown)
					node.removeEventListener("pointermove", onMove)
					node.removeEventListener("pointerup", onUp)
					node.removeEventListener("pointercancel", onUp)
					node.removeEventListener("keydown", onKey)
				}),
		)
	}),
)
