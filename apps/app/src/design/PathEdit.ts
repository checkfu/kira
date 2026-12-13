// Moving the points of a drawn path. A drawing holding one path the pen could have drawn (moves,
// lines and curves, closed or not) reads back as the pen's points; a point moved is written back
// into that path, and the drawing's viewBox fits itself around the points again, so nothing is
// cut off and the rest stays where it was drawn. Any other drawing has no points to move.
import { Effect, Queue, Schema, Stream } from "effect"
import { Mount } from "effect/ui"
import { lookOf, viewBoxOf } from "./Drawing.ts"
import { pathOf } from "./Pen.ts"
import type { PenPoint } from "./Pen.ts"
import { onStage } from "./Turn.ts"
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

/** A drawing's path whose points are being moved, in the stage's pixels. */
export interface PointsShown {
	readonly path: string
	readonly points: ReadonlyArray<{ readonly x: number; readonly y: number }>
}

/** A drawing's points as their sheet shows them: in the stage's pixels, where it is drawn. */
export const pointsShown = (
	model: {
		readonly pathPoints: {
			readonly layer: string
			readonly closed: boolean
			readonly points: ReadonlyArray<PenPoint>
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
	return { path: pathOf(shown, editing.closed), points: shown.map(({ x, y }) => ({ x, y })) }
}

/** What moving points tells the page: a point pressed, the pointer since then, in the stage's pixels. */
export const pointMessages = {
	PointPressed: { index: Schema.Int },
	PointDragged: { dx: Schema.Finite, dy: Schema.Finite },
	PointReleased: {},
	/** a press away from every point, or Enter or Escape: done moving points */
	PointsDone: {},
} as const

type PointMessage =
	| { readonly _tag: "PointPressed"; readonly index: number }
	| { readonly _tag: "PointDragged"; readonly dx: number; readonly dy: number }
	| { readonly _tag: "PointReleased" }
	| { readonly _tag: "PointsDone" }

/** The points' sheet: a press on a point carries it, a press anywhere else is done. */
export const PointTrack = Mount.makeStream("Design.PointTrack", {}, (node: HTMLElement) =>
	Stream.callback<PointMessage>((queue) => {
		const offer = (message: PointMessage) => Queue.offerUnsafe(queue, message)
		let held: { x: number; y: number } | null = null
		const onDown = (event: PointerEvent) => {
			if (event.button !== 0) {
				return
			}
			event.preventDefault()
			const index = Number(
				document
					.elementFromPoint(event.clientX, event.clientY)
					?.closest("[data-point]")
					?.getAttribute("data-point") ?? Number.NaN,
			)
			if (!Number.isInteger(index)) {
				offer({ _tag: "PointsDone" })
				return
			}
			held = { x: event.clientX, y: event.clientY }
			node.setPointerCapture(event.pointerId)
			offer({ _tag: "PointPressed", index })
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
